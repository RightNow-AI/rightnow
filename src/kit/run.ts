import { current, kitKeyOnly, kitKeySet, type Env, type Session } from "../auth/session.ts";
import { sleep, whenHere } from "../core/clock.ts";
import { describedCard, describedMemory, said, sameCard } from "./same-card.ts";
import { actionAdvice, answeredNo, upgradeAdvice, proxyStep } from "../api/client.ts";
import { measuredCopy } from "../converted-copy.ts";
import { CliError, isWorkspaceMismatch, usage } from "../core/errors.ts";
import { expectedWorkspace, pinOf } from "../core/read-workspace.ts";
import { ERRORS, isErrorCode } from "../core/codes.ts";
import type { Command, Param } from "../commands.ts";
import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { KIT_CACHE_DIR, POD_CACHE, POD_CLI, kubeManifest, kubeRefusal } from "./kube.ts";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, openSync, readdirSync, readSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { pathArg, positional } from "../core/files.ts";
import { requestLoad } from "../core/load.ts";
import { carriesYes, event, fitHint, fmt, GPU_MACHINE, nextLine, nextStep, runnable, selfArgv, selfBin, shellQuote, table, type Io, type Next, type Result } from "../core/output.ts";
import { doctor, gpuKinds, gpuNamed, gpuReport, gpusNamed, runtimeCards, numbersWords, selectedGpu, toolLeft, typeOf, type Report } from "../machine/doctor.ts";
import { confirmFiles } from "./step-lay.ts";
import { colourOn, marks, paintLines, rows as styleRows } from "../core/style.ts";
import { gainReached, lostWithKit, reachedWords, REASON_WORD, reasonLine, WORDS, type GainReached } from "../verify/verdict.ts";
import { bodySha, buildVerify, NEW_READER, newReaderNeeded, notJudged, readingFigure, readRecordResult, readVerifySnapshot, VERDICTS, type LoadRow, type NotJudged, type RecordSnapshot, type Side, type Verdict, type VerifyBody } from "../verify/report.ts";
import { engineInstall, installSteps, type EngineLines } from "./engine.ts";
import { readBom, type KitBom } from "./bom.ts";
import { canRepeatReport, deliverReport, detachedPostUnknown, lostDelivery, outstandingWait, readRun, reportUnavailable, uncertainPost, unconfirmedReport, type ReportWorkspace } from "./verification-post.ts";
import { KIT_KEYS } from "./keys.ts";
import { MANIFEST_FILE, sha256File } from "./pull.ts";
import { basename, dirname, join, resolve } from "node:path";
import { HOME_FILE, readHome, type ModelRef } from "./home.ts";
import {
  ALLOW_UNREAD_FLAG,
  BY_BUS,
  cancelLaunch,
  claimDetach,
  DETACH_OUT,
  DETACH_RECORD,
  DETACHED_ENV,
  VERIFY_ATTEMPT,
  detachedAlive,
  detachedEnd,
  detachedPhase,
  failedProgram,
  gpuEnv,
  gpuGuard,
  gpuKeys,
  reserveGpus,
  selectionChanged,
  SPEED_WARNING,
  kitDevices,
  visibleCards,
  visibleNumbers,
  hasVerifyOut,
  hfSnapshot,
  holdGpus,
  LOCK,
  activeLock,
  liveDetached,
  measurementWork,
  minimumGpus,
  modelFolder,
  modelInput,
  kitPrint,
  modelLayout,
  modelPrint,
  modelPrintV1,
  openStep,
  openKit,
  peekKit,
  PRINT_V,
  privateStepEnv,
  processStart,
  programArgv,
  programLimitS,
  readDetached,
  hasVerifyDispatch,
  readVerifyDispatch,
  readVerifyModel,
  verifyOrigin,
  type VerifiedOn,
  readVerifyReply,
  requireGpuCount,
  requireLinux,
  logTail,
  onItsMachine,
  type There,
  marksWithoutKit,
  NO_LIST,
  resolveModel,
  runStep,
  snapshotRevision,
  verifyModelPresent,
  verifyOutTime,
  verifyClaimed,
  verifyRunning,
  verifyUnfinished,
  recordLaunch,
  selectedWorker,
  writeDetached,
  writeVerifyModel,
  saveVerifyPosted,
  saveVerifyDispatch,
  finishVerifyDispatch,
  checkVerifySend,
  withVerifySend,
  type Detached,
  type DetachPhase,
  type LocalKit,
  type StepKit,
  type ModelFrom,
  type ProgramName,
  type StepRun,
  ENGINE_KEY,
  maskWords,
  shellWords,
  typedKey,
  TAMPERED,
  openAnyKit,
} from "./local.ts";
import type { AnyManifest, Manifest } from "./manifest.ts";
import { answers, healthUrl, kitOnText, servePort, readLog, STAYS_OFF, watchKit, type KitOn, type OffWhy } from "./on.ts";
import { sendReport, verifyCrashed } from "./report.ts";
import { selectionOf, startedHere, stopLine, type StartSystem } from "./deploy-start.ts";
import { callWords, everyLength, givesWords, lengthsData, lengthWords, paperData, paperWords, REPLAYED, restartWords, sizeData, sizeWords } from "./step-papers.ts";
import { foldSays } from "../original-settings.ts";
import { noGainThere, shownMachine } from "./step-elsewhere.ts";
import { slowestSays } from "./step-slowest.ts";
import { callsOf, AFTER_CHECK, AFTER_CHECK_THERE, BEFORE_USE, KIT_THERE, takesSizes, setWords, NO_ORIGINAL, useData, useLines, useText, askedWords, gainSays, GAIN_IN, gradeWords, judgedOf, measuredWords, partWords, rivalWords, underGain, type MeasuredOn, type UseIn } from "./step.ts";
import { Plain, sweepPlaces } from "./plain.ts";
import { longData, longWords } from "./step-long.ts";
import { examplesOf, forgetOwn, keptOwn, lastExamples, ownData, ownResult, ownTime, requestsForm, requestsNext, runOwn, tablePlace, KINDS, OWN_STAYS, type OwnRun } from "./step-requests.ts";
import { namesFolder, noRowsBeside, rowsOf, ROWS_ASK, ROWS_FORM, ROWS_JUDGED, ROWS_SAYS } from "./step-rows.ts";
import { noSounds, soundFiles, soundsOf, SOUNDS_ASK, SOUNDS_FORM, SOUNDS_SAYS } from "./step-sounds.ts";
import { RECORDED_CALL, recordedCall, originalOnlyHere, answerFigures, answersKept, answersLast, answerWords, BESIDE_ON, forgetAnswers, besideKept, besideLate, checkInputs, checkLog, timeHere, endsAlike, FELL, fellBefore, forgetBeside, forgetCheck, getModel, holdModel, holdPython, kitPython, lacksPlain, lastAnswer, logOf, lookAnswer, lookKept, wholeKept, neededWords, noPython, packageLines, PACKAGES, passedHere, plainNeeds, plainLine, pythonOf, saysNo, runCheck, UNBUILT, wholeNeeded, wholeAnswer, withRuntime, SECOND, type CheckOptions, type Holds, type StepAnswer } from "./step-check.ts";
import { changedSince, heldModel, OTHERS_REACH, OTHERS_REACH_LINES, serveStep } from "./step-serve.ts";
import { askData, askWords, firstPath, NOT_DONE, pageWords, startTail, startWords, takesWords } from "./step-texts.ts";
import { ELSEWHERE, fillsCard, noneFree, noRoom, requireAnswerRoom, roomBeside, roomData, roomWords as takenRoom, takenNow, takenWords } from "./step-room.ts";
import { ANSWERS_ASKED, ANSWERS_QUESTION, answersAsk, answersKey, answersResult, answersStart, runAnswers } from "./step-answers.ts";
import { checkLimitS, checkTime, longerThanTold, PAST, timeData, timeSays, timeWhy, timeWords, type CheckTime } from "./step-time.ts";
import { mendOf, type Mend } from "./step-lacks.ts";
import { AGREED_PARAM, agreedForm, keepYes, notCompared, notForThis, saidYes, UNCHECKED_HINT, UNCHECKED_NEXT, uncheckedAsk, yesWords } from "./step-unchecked.ts";
import { ENGINE_KITS, holdPath, INSIDE_SAYS, readLine, startsTwice, wordLines, wordNotes, wordsOf, containerLines, type StepEngine } from "./step-engine.ts";
import { atWork, atWorkWords, fitOf, fitWords, lookInside, refuses, type Fit } from "./step-engine-here.ts";
import { getSecond, savedSecond, secondOf } from "./step-second.ts";
import { HF_ELSEWHERE, hfStart, type HfStart } from "../hf-line.ts";
import { BACK } from "./way-back.ts";
import { modelLine, ownModel } from "./step-model.ts";
import { askingOf, CODE, codeOf, usedUp } from "../core/asking.ts";
import { BESIDE_ASKED, besideAsk, besideInput, BESIDE_LOOK, besideLimit, besideMost, besideNeeds, besideNext, besideOf, besideRoom, besideSays, besideWords, checkFile, needsCompiler } from "./beside.ts";
import { gainsData, hereRows, NOT_SURE, settingsHere, settingsRows, sureRows, type Here } from "./step-gains.ts";
import { folderOfCheck, keepFolder, withFolder, type CheckedFolder } from "./step-folder.ts";
import { forgetPython, keepPython, madeData, madePython, madeSays, startText } from "./step-made.ts";
import { agentAbove, agentMarks } from "../core/agent.ts";
import { answeredWith, answeredYes } from "../core/yes.ts";
import { sharedGpuFile } from "../own/able.ts";
import { compilerLacks, headersHere, holdOutside, isOwnPython, ownPythonUsed, programKit, programOf, withOwnPython } from "../own/road.ts";
import { compilerStep, linuxInstall, systemWord } from "../own/able.ts";
import { personHere } from "../profiles/profiles.ts";
import { checkedIds, checkedGpus, checkSend, keepBeside, keepMachine, ranAsRoot, ranInOurs, machineAsRoot, machineAt, machineOfReport, reportOf, sendStepReport, sentVerdict, type StepReport } from "./step-report.ts";
import { verifyRoot, ensureVerifyWork, isRecordKit, shownSelection, verifyWork, type RecordKit, type UkKit } from "./uk.ts";
import { metricWords, withKit, type Metric } from "./contract.ts";
import { downloadLine, MODEL_LIST, modelFilesMissing, modelFilesShort, modelListPaths, privateFolderProblem, requireModelFiles, requirePrivateFolder, selectionAt, selectionDiffers, selectionWords, shortWords, signedModelFiles, type ModelFiles, type SelectionProblem } from "./weights.ts";

/**
 * The kit on this machine: `kit check`, `kit warm`, `kit serve`, `kit verify` and `kit rollback`. Each first checks the
 * kit folder again against its signed list (kit/local.ts), then runs only the kit's own program for that word
 * (kit/uk.ts). The CLI installs, measures and grades nothing itself.
 */

type State = "true" | "false" | "unknown";
export interface Fits { gpu: State; engine: State }
export type { Side };

/** NVIDIA's GPU type as a kit names it (fit.gpu) or doctor reads it (sm): its digits, and the letter after them, if any.
 * Any other maker's target (fit.gpu is any lowercase token, uk.ts) is never read as digits: it is that whole word or another one. */
const SM = /^sm_([0-9]{2,3})([a-z]?)$/;

/**
 * How this machine's GPUs compare with the kit's, and by what. By type when both the kit's own GPU type (its signed
 * manifest.json's fit.gpu) and this machine's (doctor's sm, read on NVIDIA) are known: the same vendor, the same
 * digits and at least the order's GPU count, whatever the card's name says (an NVIDIA B200 SXM6 180GB fits a kit made
 * on an NVIDIA B200), as the kit's own loader decides. A letter after the kit's digits (sm_100a) is the target's own
 * suffix: a kit built for it runs on exactly those digits, so the digits decide, never a nearby type. When the kit names
 * the measured GPU's memory (`kitMemoryGb`), a card of the same type with other memory is another card (an H100 is not
 * an H200): it must be within a tenth of it. Another maker's GPU is compared the same way where its driver says what a
 * compiler builds for on it (doctor's type): that whole word, for a word has no part that may differ. Else by name, as
 * the order names the GPU (kit/same-card.ts).
 */
export function gpuFit(order: Pick<AnyManifest["order"], "gpu_vendor" | "gpu_name" | "gpu_count">, m: Report, kitGpu?: string | null, kitMemoryGb?: number | null, linuxAlone = true): { state: State; by: "type" | "name" } {
  // A kit that names its own systems is held to them by runsOn, and here to the card alone.
  if (linuxAlone && m.os !== "linux") return { state: "false", by: "name" };
  const maker = said(order.gpu_vendor), target = said(kitGpu);
  if (m.other_gpus && maker) m = gpuReport(m, maker);
  if (!m.gpu) return { state: "unknown", by: "name" };
  const kit = target ? SM.exec(target) : null;
  const here = m.gpu.sm ? SM.exec(m.gpu.sm) : null;
  // Two whole words, both from a driver: the kit's from the GPU that it was measured on, and this one's.
  // A kit whose own driver said none carries a word that stands for that, and then the names decide as on a computer that says none.
  const word = target && typeOf({ type: target }) !== null && m.gpu.type !== undefined ? typeOf(m.gpu) : null;
  const match = kit && here ? Number(kit[1]) === Number(here[1]) : word !== null ? word === target : null;
  const by = match === null ? "name" : "type";
  // Even unlike cards can all report the same target. A different target rules every one of them out.
  if (match === false || (maker !== null && m.gpu.vendor !== maker) || m.gpu.count < order.gpu_count) return { state: "false", by };
  if (m.gpu.mixed || (by === "name" && m.gpu.name === "unknown")) return { state: "unknown", by };
  // With neither a type nor a name that a tool could say, the memory can still rule this GPU out, and only the kit's own check can confirm it.
  const open = match === null && (maker === null || describedCard(order.gpu_name));
  if (match === null && !open && !sameCard(m.gpu.name, order.gpu_name, m.gpu.vendor)) return { state: "false", by };
  kitMemoryGb ??= describedMemory(order.gpu_name);
  if (kitMemoryGb != null) {
    const gb = m.gpu.memory_gb;
    if (gb === null || !Number.isFinite(gb) || gb <= 0) return { state: "unknown", by };
    if (Math.abs(gb - kitMemoryGb) > kitMemoryGb / 10) return { state: "false", by };
  }
  return { state: open ? "unknown" : "true", by };
}

/**
 * Does this machine match what the kit was made for? Each kit step decides what a mismatch means.
 * A machine that is not Linux never fits, since a kit's programs run only there. `kitGpu` is the kit's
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

/** Only validated numbers go into a command line, never a UUID or raw environment text. */
function gpuLaunch(name: string, numbers: number[], scope?: number[] | null) {
  const way = BY_BUS[name], masked = !way && scope && numbers.every(n => scope.includes(n)) ? scope : null;
  const vars = { ...(way ? { [way[0]]: way[1] } : masked ? { ROCR_VISIBLE_DEVICES: masked.join(",") } : {}),
    [name]: (masked ? numbers.map(n => masked.indexOf(n)) : numbers).join(",") };
  return { vars, line: Object.entries(vars).map(pair => pair.join("=")).join(" ") };
}
// A deploy can ask for approval between this selection and the actual check. Keep its identities off the wire.
const selectedAtLook = new WeakMap<number[], string[]>();
const keySource = (key: string) => key.startsWith("index-") ? "index" : key.startsWith("bus-") ? "bus" : "uuid";

// Earlier checks stored only driver numbers. When an identity is available at both ends it takes precedence.
function remapNumbers(host: Report, numbers: number[], ids: string[]): number[] | null {
  const cards = host.gpus ?? [], keys = gpuKeys(cards);
  if (numbers.length !== ids.length) return null;
  const mapped = numbers.map((n, i) => {
    const match = cards[keys?.indexOf(ids[i]!) ?? -1];
    if (match) return match.index;
    const same = keys?.[cards.findIndex(g => g.index === n)];
    if (!cards.length || (same && keySource(same) !== keySource(ids[i]!))) return n;
    return null;
  });
  return mapped.every(n => n !== null) && new Set(mapped).size === mapped.length ? mapped : null;
}
/**
 * A computer with unlike GPUs where nobody named any: a kit was made for one type, so this command sees the GPUs of that
 * type alone, as many as the kit takes, and no other one is touched. The very card of the kit's name comes first, then the free
 * ones, then those with the most free memory. A named or checked set keeps its order and all its cards.
 * The driver's numbers label the cards. A command line uses the corresponding runtime positions.
 */
export function itsGpus(kit: StepKit, host: Report, env: Env, checked: number[] | null | false = null, savedScope?: number[] | null): { env: Env; numbers: number[]; name: string; line: string } | null {
  if (!host.gpu || checked === false) return null;
  const { name, chosen, unmapped, scope } = visibleCards(host, env), order = kit.manifest.order, need = order.gpu_count;
  if (unmapped) return null;
  const previous = checked && selectedAtLook.get(checked);
  if (previous && checked) {
    checked = remapNumbers(host, checked, previous);
    if (!checked) return null;
  }
  if (chosen !== null) {
    const requested = visibleNumbers(host, env);
    if (!requested || (checked && checked.join(",") !== requested.join(","))) return null;
    checked = requested;
  }
  if (!checked && (!host.gpu.mixed || !BY_BUS[name])) return null;
  const use = (n: number) => host.gpus?.find(g => g.index === n), used = (n: number): number => use(n)?.memory_used_mib ?? 0;
  // A plain report can still confirm a checked number on a uniform host without per-card type data.
  const kinds = gpuKinds(host.gpu);
  const groups = kinds ?? (checked && !host.gpu.mixed ? [{ ...host.gpu, numbers: host.gpus?.map(g => g.index) ?? checked }] : []);
  const fit = groups.flatMap(k => {
    const gpu = kinds ? selectedGpu(host.gpu!, k.numbers) : host.gpu;
    if (!gpu || k.numbers.length < need) return [];
    const state = gpuFit(order, { ...host, gpu }, kit.step.chip.target, null, false).state;
    if (state === "false" || (!checked && state !== "true")) return [];
    if (checked && (checked.length < need || !checked.every(n => k.numbers.includes(n)))) return [];
    const numbers = checked ?? [...k.numbers].sort((a, b) => Number(use(a)?.busy ?? false) - Number(use(b)?.busy ?? false) || used(a) - used(b) || a - b).slice(0, need).sort((a, b) => a - b);
    return [{ named: gpuNamed(k), numbers, own: sameCard(k.name, order.gpu_name, host.gpu!.vendor), busy: numbers.some(n => use(n)?.busy), free: k.memory_gb === null ? -Infinity : k.memory_gb * 1024 - Math.max(...numbers.map(used)) }];
  }).sort((a, b) => Number(b.own) - Number(a.own) || Number(a.busy) - Number(b.busy) || b.free - a.free || a.numbers[0]! - b.numbers[0]!)[0];
  if (!fit) return null;
  const ordered = runtimeCards(host.gpus ?? [], !!BY_BUS[name]);
  if (!ordered) return null;
  const byIndex = new Map([...ordered].map(([i, g]) => [g.index, i]));
  const ordinal = (n: number) => byIndex.get(n) ?? n;
  const positions = fit.numbers.map(ordinal), outer = (scope?.map(g => g.index) ?? savedScope)?.map(ordinal);
  const launch = gpuLaunch(name, positions, outer);
  const ids = gpuKeys(fit.numbers.map(n => use(n) ?? n));
  if (ids) selectedAtLook.set(fit.numbers, ids);
  // Keep explicit names and both levels of a HIP mask intact. Only the printable line needs numbers.
  return { env: gpuEnv(host, chosen ? env : { ...env, ...launch.vars }), numbers: fit.numbers, name: `${numbersWords(fit.numbers)}, ${fit.named}`, line: launch.line };
}

const programGpus = (gpus: number[], name: string, in_front: string) => ({
  gpus, in_front, says: `The kit uses ${name}. Start your own program with ${in_front} in front of its line.`,
});

/** Reuse older driver numbers. Only a conflict with the saved selection returns false. */
function currentNumbers(host: Report, work: string, a: StepAnswer, env: Env): number[] | null | false {
  const numbers = checkedGpus(work, a.quick, !!a.beside), ids = checkedIds(work, a);
  if (ids === false) return false;
  if (ids === null) return numbers?.length ? numbers : null;
  if (numbers?.length) return remapNumbers(host, numbers, ids) ?? false;
  const devices = visibleCards(host, env).devices ?? host.gpus;
  if (!devices?.length) return ids.some(id => id.startsWith("name-")) ? false : null;
  const keys = gpuKeys(devices)!;
  if (ids.length !== keys.length) return false;
  if (ids.some(id => id.startsWith("name-")) || devices.some(g => typeof g === "string")) return ids.join() === keys.join() ? null : false;
  // Without a mask the same cards can appear in another order. Of the unmatched readings,
  // only a replacement from the same source proves a change. A missing UUID can leave just a bus or index.
  const gone = ids.filter(id => !keys.includes(id)).map(keySource);
  const added = keys.filter(id => !ids.includes(id)).map(keySource);
  for (const source of new Set(gone)) {
    if (gone.filter(s => s === source).length > added.filter(s => s !== source).length) return false;
  }
  return null;
}

function differentSelection(prior: number[] | null | false, its: ReturnType<typeof itsGpus>, host: Report, env: Env): boolean {
  return prior === false || (prior !== null && prior.join() !== (its?.numbers ?? visibleNumbers(host, env))?.join());
}

/** A visible device set can still lack a confirmed type or required capacity. */
function uncertainGpu(f: Fits, m: Report): string | null {
  if (!m.gpu || f.gpu !== "unknown") return null;
  if (m.gpu.mixed) return "GPU types or memory differ. Select matching GPUs and check again.";
  if (m.gpu.name === "unknown") return "The GPU name could not be read. Check the devices on the kit host.";
  return "GPU memory could not be read. Check the capacity on the kit host.";
}

function fitText(k: LocalKit, f: Fits, m: Report): string {
  const o = k.manifest.order;
  const made = `made for ${o.gpu_count}x ${o.gpu_name} with ${o.engine} ${o.engine_version}`;
  if (m.os !== "linux") return `It was ${made}. This kit runs only on Linux with those GPUs, so it cannot run on this machine.`;
  const uncertain = uncertainGpu(f, m);
  if (uncertain) return `It was ${made}. GPU fit unconfirmed. ${uncertain}`;
  const compared = m.gpu ? ` Compared: ${comparedText(o, m, k.uk.fit.gpu)}${k.uk.fit.gpu_memory_gb == null ? "" : ", GPU memory"}${m.engine ? ", and the engine build" : ""}.` : "";
  if (f.gpu === "true" && f.engine === "true") return `It fits this machine (${made}).${k.uk.optimized ? ` ${ONE_BUILD(o)}` : ""}${compared}`;
  if (f.gpu === "false" || f.engine === "false") {
    const here = f.gpu === "false" && m.gpu ? `GPU: ${m.gpu.count}x ${m.gpu.name}${typeOf(m.gpu) !== null ? ` (${typeOf(m.gpu)})` : ""} here` : m.engine ? `engine: ${m.engine.name} ${m.engine.version} here` : "engine";
    return `It was ${made}. This machine differs (${here}), so its numbers here may not match ours.${compared}`;
  }
  if (!m.gpu) return `It was ${made}. No GPU was read on this machine (check nvidia-smi, amd-smi or rocm-smi).`;
  return `It was ${made}. The engine on this machine could not be read.${compared}`;
}

/**
 * The exact lines that get the kit's engine, when the engine here is another build or none was read, and the kit says where
 * its engine comes from (kit/engine.ts), as a step's data carries them. null on a machine no engine would make fit: off
 * Linux, or another GPU.
 */
export function engineLines(k: LocalKit, f: Fits, m: Report): EngineLines | null {
  const lines = m.os !== "linux" || f.engine === "true" || f.gpu === "false" || uncertainGpu(f, m) ? null : engineInstall(k.manifest.order, k.engine);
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
 * Stop a slow verification send before the site's own timeout. A forwarded 503 can
 * still arrive earlier, even after the API accepted the report.
 */
export const VERIFY_POST_MS = 50_000;

export interface KitDeps {
  /** Physical GPUs already chosen by the check before an interactive deploy or update. */
  stepGpus?: number[];
  keys?: Readonly<Record<string, string>>;
  /** The public model lookup made by update, separate from the RightNow session. */
  modelFetch?: (url: string, options: RequestInit) => Promise<Response>;
  machine?: (engine?: Manifest["order"]["engine"]) => Report | Promise<Report>;
  session?: () => Promise<Session>;
  env?: Record<string, string | undefined>;
  /** Tests only: whether a terminal or the systemd journal holds this process's output (else stdout and JOURNAL_STREAM are read). */
  attached?: () => boolean;
  timeoutMs?: number;
  stopAfterMs?: number;
  /** Tests only: the terminal and the ticker of the line that moves. */
  live?: CheckOptions["live"];
  /** Tests only: how long a verify's send waits for RightNow's answer (VERIFY_POST_MS). */
  postMs?: number;
  /** Tests only: how long between two looks at a served engine's health address. */
  healthMs?: number;
  /** Tests only: how long between two looks at a GPU that a program has perhaps just left. */
  freesMs?: number;
  /** Tests only: the command line a detached verify runs this CLI as (the shipped CLI runs itself, selfArgv). */
  self?: readonly string[];
  /** Tests only: the platform a kit step is asked on, for what is said before a program runs. */
  platform?: string;
  /** Tests only: the processor beside it (process.arch), as a step kit's systems name one. */
  arch?: string;
  /** Tests only: how a kit deploy started is read (its record and its process). */
  system?: StartSystem;
  /** Tests only: whether one of these C compilers works on this machine (own/compiler.ts). */
  compiler?: (names: readonly string[], env: Record<string, string | undefined>) => Promise<boolean>;
  /** Tests only: what this Python says of its header files (own/environment.ts). */
  headers?: typeof headersHere;
  /** Tests only: a person at their own terminal, and what they answer there. */
  person?: { answers: (question: string) => Promise<boolean> };
  /** Tests only: whether a coding agent opened one of the programs above this one (core/agent.ts agentAbove). */
  above?: () => boolean;
}

/** This computer with a new reading of its GPUs. */
async function gpusAnew(m: Report, d: KitDeps): Promise<Report> {
  const { available_mib: _, gpus: _use, free_gpus: _free, ...before } = m;
  return gpuReport({ ...before, ...await (d.machine ? d.machine() : gpusNamed()) }, m.gpu?.vendor ?? "");
}
/** The refusal of a GPU that is in use and that no free one stands in for, or null: every other one stays the guard's own. */
function inUse(m: Report, need: number, env: Env, again: Next, allowUnread: boolean | undefined): CliError | null {
  try { gpuGuard(m, need, env, again, allowUnread); return null; } catch (e) {
    return e instanceof CliError && e.code === "gpu_busy" && Array.isArray(e.data?.free_gpus) && e.data.free_gpus.length < need ? e : null;
  }
}
/** So many times a GPU that is in use is looked at again, once a second. */
const FREES_LOOKS = 10;
/**
 * A program that has just ended gives its GPU back when the driver has cleaned up, a second or two later. So a GPU that is in use
 * is looked at again for some seconds before anybody hears no. Gives the last reading: whoever asked holds it to the guard, and
 * what is really in use is refused there as ever. A GPU that is free needs no wait.
 */
async function onceFree(m: Report, d: KitDeps, o: { read: () => Promise<Report>; need: number; env: Record<string, string | undefined>; io: Io; allowUnread?: boolean | undefined; again: Next }): Promise<Report> {
  const every = d.freesMs ?? (d.machine ? null : 1_000);
  const inUse = (r: Report): boolean => {
    try { gpuGuard(r, o.need, o.env, o.again, o.allowUnread); return false; } catch (e) { return e instanceof CliError && Array.isArray(e.data?.busy_gpus); }
  };
  if (every === null || !inUse(m)) return m;
  if (!o.io.json) o.io.err("Waiting for the GPU to be free");
  let now = m;
  for (let look = 0; look < FREES_LOOKS && inUse(now); look++) {
    await sleep(every, o.io.signal);
    checkVerificationActive(o.io.signal);
    now = await o.read();
  }
  return now;
}

/** Inspect the runtime named by the opened kit. The installed version still has to match. */
export async function kitMachine(kit: LocalKit | StepKit, d: KitDeps): Promise<Report> {
  const engine = "step" in kit ? undefined : kit.manifest.order.engine;
  const report = await (d.machine ? d.machine(engine) : doctor(undefined, undefined, engine)), maker = said(kit.manifest.order.gpu_vendor);
  return maker ? gpuReport(report, maker) : report;
}

/** Keep unread selection details on the terminal and all device names out of reports. */
function tellSelection(host: Report, env: Env, io: Io): void {
  if (io.json) return;
  const { notice } = visibleCards(host, env);
  if (notice) io.err(notice);
}

/** Only the older kit's verify program shares the physical reservation with step checks. */
function runReserved(kit: LocalKit, step: ProgramName, host: Report, d: KitDeps, env: Env, again: Next | null, allowUnread: boolean | undefined, options: Parameters<typeof runStep>[2]): Promise<StepRun> {
  tellSelection(host, env, options.io);
  if (!again) return runStep(kit, step, options);
  const start = async () => {
    const now = await gpusAnew(host, d);
    checkVerificationActive(options.io.signal);
    if (!sameGpus(host, now) || selectionChanged(host, now, env)) {
      throw new CliError("gpu_unread", "The selected GPUs changed during preparation.", "machine", "Nothing was started. Check the GPU selection and try again.");
    }
    gpuGuard(now, kit.manifest.order.gpu_count, env, again, allowUnread);
    const unread = step === "verify" && (visibleCards(host, env).useUnread || visibleCards(now, env).useUnread);
    return runStep(kit, step, unread ? { ...options, on: { ...options.on, speed_warning: "gpu_unread" } } : options);
  };
  return step === "verify" ? reserveGpus(host, env, start) : start();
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
  modelNotice?: ModelNotice;
  environmentNotice?: string;
  /** serve preview only: why the kit's start would be refused for want of its own verify on this folder (ownVerify). */
  unverified?: Unverified;
}

/**
 * Whether this kit already ran or was verified on this machine: a kept verify of it (any verdict: its programs ran
 * here), or its serve log where its loader said ON. Only then is another engine version an upgrade away from it.
 */
function ranHere(kit: LocalKit, env: Record<string, string | undefined>): boolean {
  if (readVerifyModel(kit, env) !== null) return true;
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
  // A standalone serve can be the first command after a pull or a restart.
  // Check the selected copy before returning a launch line. Stock stays available.
  if (name !== "rollback") requireVerifyReader(kit);
  // Every step, serve and rollback under --json included: the line they give runs only on Linux.
  requireLinux(kit.manifest, d.platform);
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
  const target = servePort(kit.uk.serve, extra);
  const records = [...new Set([dirArg, kit.dir, dirname(kit.dir)])].flatMap(dir => {
    const on = startedHere(dir, run, system);
    return on ? [{ dir, on }] : [];
  });
  for (const { dir, on } of records) {
    if (target !== null && on.port !== null && on.port !== target) continue;
    const stop = nextLine(stopLine(run, dir, on.instance));
    const conflict = records.some(({ on: other }) =>
      (other.pid === on.pid || other.port === on.port || other.port === null) &&
      (other.instance !== on.instance || other.port !== on.port || other.selection !== on.selection));
    if (target === null || on.port === null || conflict) {
      throw new CliError("already_started", "A process from this run is active. RightNow could not confirm the port for this start.", "refused",
        `Nothing was started or stopped. Check the port and the running process. To stop only that process in your own shell: ${stop}`,
        { data: { run, pid: on.pid, port: conflict ? null : on.port } });
    }
    if (on.selection !== selectionOf(kit.dir, model)) {
      throw new CliError("already_started", "A process from this run recorded the same port. It may serve another kit or model.", "refused",
        `Nothing was started or stopped. Check which process you intend to stop. To stop only that existing process in your own shell: ${stop}`,
        { data: { run, pid: on.pid, port: on.port } });
    }
    const again = serverLine(name, kit.dir, model, extra);
    throw new CliError("already_started", `A process started by deploy is still running. It recorded port ${on.port}, so ${name === "rollback" ? "stock" : "the kit"} was not started there.`, "refused",
      `Nothing was started, and nothing was stopped. To stop that kit and then ${name === "rollback" ? "run stock" : "serve it here"}, run the whole line in Bash on the Linux kit host: ${stop} && ${again}`,
      { data: { run, pid: on.pid, port: on.port } });
  }
}

/** A port as a private kit's serve.sh takes it: 1 to 65535, with no leading zero. */
const PRIVATE_PORT = /^[1-9][0-9]{0,4}$/;

/**
 * A private kit's serve.sh and serve-stock.sh take no words, or exactly --port N, and listen on 127.0.0.1 only: any other
 * word after the double dash would end the program with exit 2, so it is refused here before anything starts.
 */
function privateExtra(extra: readonly string[] | undefined): void {
  if (!extra || extra.length === 0) return;
  if (extra.length === 2 && extra[0] === "--port" && PRIVATE_PORT.test(extra[1]!) && Number(extra[1]) <= 65535) return;
  throw usage("A private kit's engine takes only --port after the double dash.",
    "Nothing was started. Its engine listens on 127.0.0.1 on this machine only. Give no words after the double dash, or exactly --port and a port from 1 to 65535.");
}

async function stepOn(kit: LocalKit, dir: string, name: Exclude<ProgramName, "verify">, o: StepOptions, d: KitDeps, beforeWarm?: () => void): Promise<StepOut> {
  if ((name === "serve" || name === "rollback") && kit.uk.private_model) privateExtra(o.extra);
  const { folder: model, from: model_from } = resolveModel(o.model, d.env ?? process.env, kit.uk.model, !!kit.uk.private_model);
  const serveNeed = name === "serve" && kit.uk.optimized ? kit.manifest.order.gpu_count : undefined;
  const host = await kitMachine(kit, d), env = gpuEnv(host, d.env ?? process.env);
  const machine = kitDevices(host, env, serveNeed);
  let modelNotice: ModelNotice | undefined;
  let environmentNotice: string | undefined;
  let beforeUse = name === "warm" ? beforeWarm : undefined;
  // What follows the double dash reaches the engine: for an optimized kit's own program, only where it listens.
  if (name === "serve" && kit.uk.optimized) listenOnly(kit, model, o.extra);
  // A public optimized kit serves only after its own verify passed on this model folder, the folder unchanged since
  // (ownVerify): a start without one is refused, and a preview says so. Asked only where the kit fits this machine: a GPU
  // or an engine build that is another one has its own answer below (kit_does_not_fit, or stock on upgrade day). Stock
  // (kit rollback, a stock kit) needs no verify.
  const fitted = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  const own = name === "serve" && kit.uk.optimized && fitted.gpu !== "false" && fitted.engine !== "false" && !uncertainGpu(fitted, machine)
    ? ownVerify(kit, model) : "bound";
  const unverified = own === "bound" ? undefined : own;
  // A service manager may restart with another MODEL long after an update. Check the
  // selected home again before giving a line or running it. Stock remains available.
  if (name !== "rollback" && kit.uk.optimized) requireRevision(kit, model);
  // A private kit's folder that cannot match its selection: never served or warmed. Stock (rollback) is never refused.
  if (name !== "rollback") requirePrivateFolder(kit, model);
  if (name === "serve") {
    const given = resolve(pathArg(dir));
    const direct = existsSync(join(given, MANIFEST_FILE));
    // An explicit kit (even a symlink) stays on that kit, including a previous slot.
    // Look beside the actual signed folder, never beside a caller's alias.
    let home: ReturnType<typeof readHome> | undefined;
    try {
      home = readHome(direct ? dirname(kit.dir) : given, "lookup");
    } catch (e) {
      // An explicit folder still works beside a torn home. Unsafe ownership stays a refusal.
      if (!direct || !(e instanceof CliError) || e.code !== "kit_home_invalid") throw e;
      modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    const slot = basename(kit.dir);
    if (!direct && (home?.current !== slot || home.run_id !== kit.manifest.run_id)) {
      throw new CliError("kit_home_invalid", "The kit home changed while opening the kit.", "refused",
        "Nothing was started. Check the kit in use before serving it.");
    }
    const which = home?.current === slot ? "current" : home?.previous === slot ? "previous" : null;
    const expected = which === "current" ? home?.current_model_ref : which === "previous" ? home?.previous_model_ref : undefined;
    if (which && home?.unreadable?.includes(which)) modelNotice = modelAdvice(kit, model, "unconfirmed");
    // A standalone kit can have a saved check even without a home. When both
    // exist the selected home wins over a later check of another directory.
    const kept = readVerifyModel(kit);
    const moved = expected ? selection(kit, model) !== expected.selection : kept?.folder !== model;
    const prior = expected ?? kept;
    // A retained report or unreadable record establishes a prior check, but
    // cannot tell us which files were checked. A first use has neither.
    const unbound = !prior && (verifyModelPresent(kit) || hasVerifyOut(kit));
    const changed = !!modelNotice || unbound || (!!prior && (moved || !prior.print || kitPrint(kit, model) !== prior.print));
    const listed = kit.manifest.files.some(f => f.path === MODEL_LIST);
    if (changed && !listed && expected?.layout) {
      // Old kits cannot compare contents. Retain their existing refusal for a known different layout.
      const layout = modelLayout(model);
      if (layout && layout.digest !== expected.layout) throw otherHomeModel(kit, model);
    }
    if (changed || (!expected && verifyUnfinished(kit)) || newerFailure(kit, model) || uncertainFolder(kit, model, kept)) {
      modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    // A private kit's engine starts only on files its own verify that passed matched to the files its order selected,
    // every one of them as it was then: a change, a folder no verify of this kit bound, or a selection that cannot be
    // confirmed starts nothing, where a public kit only warns. The binding alone decides (privateBinding): the home's
    // reference for this kit names the folder as `rightnow update` last saw it, so this kit's verify that passed on the
    // folder as it is now binds it however that reference reads, and the verify a refusal names is the step that clears
    // it. Then nothing is left to warn about. A verify of another kit in the same home (the kit in use before a switch)
    // never binds it. A preview starts nothing: it says the selection is unconfirmed when the folder is not bound.
    if (kit.uk.private_model) {
      const bound = privateBinding(kit, model, expected);
      if (bound === "bound") modelNotice = undefined;
      else if (o.run ?? !o.io.json) throw privateWithheld(kit, model, bound, { extra: o.extra });
      else modelNotice = modelAdvice(kit, model, "unconfirmed");
      beforeUse = () => {
        if (!direct) {
          const current = readHome(given, "lookup");
          if (current?.current !== slot || current.run_id !== kit.manifest.run_id || JSON.stringify(current) !== JSON.stringify(home)) {
            throw new CliError("kit_home_invalid", "The kit home changed before serving.", "refused",
              "Nothing was started. Check the kit in use before serving it.");
          }
        }
        // A later passing check of different files cannot describe the files
        // this invocation selected before the engine began loading.
        if (readVerifyModel(kit)?.print !== kept?.print) throw privateWithheld(kit, model, "changed", { extra: o.extra });
        requirePrivateBinding(kit, model, expected, { extra: o.extra });
      };
    }
    // A preview never reads weights, launches a process or sends a report.
    // A replaced model record can describe the new files even when the report still belongs to the old ones.
    const conflicting = () => {
      const reply = readVerifyReply(kit);
      return reply === "changed" || (!reply && readVerifyDispatch(kit) === "blocked");
    };
    if (!unverified && listed && (o.run ?? !o.io.json) && (changed || (modelNotice && conflicting()))) {
      const print = await checkedModelPrint(kit, model, expected?.layout, o.io);
      if (!print) throw withheldStart(kit, model, o.extra);
      if (!direct) {
        const selected = readHome(given, "lookup");
        if (JSON.stringify(selected) !== JSON.stringify(home)) {
          throw new CliError("kit_home_invalid", "The kit selection changed while checking the model.", "refused",
            "Nothing was started. Check the selected kit and model before starting again.");
        }
      }
      if (!o.io.json) o.io.err((unbound || !changed ? "The saved model selection is unavailable." : "The folder or its metadata changed.") +
        " All listed files match the kit. No new verification ran.");
    }
    // No file is read whole for a start that cannot be: the kit's own verify on this folder comes first (ownVerify above).
    if (unverified) {
      if (o.run ?? !o.io.json) throw unverifiedStart(kit, model, unverified, o.extra);
      modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    // A saved check describes the original machine. Keep a direct start and
    // its file checks independent of this warning. Stock has no such dependency.
    if (!modelNotice && kept?.folder === model) {
      environmentNotice = environmentChange(kept, machine)?.message;
      if (environmentNotice) modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    if (modelNotice && o.run && !o.io.json) o.io.err(modelWarning(modelNotice, environmentNotice));
    else if (modelNotice && o.run) event(o.io, { event: "kit", step: name, ...modelNotice });
  }
  // A private kit's warm starts its engine on the folder: only after its own verify that passed bound the folder, as it is
  // now. Its order is verify, then warm, then serve. A public kit warms before its verify, as before.
  if (name === "warm" && kit.uk.private_model) {
    beforeUse = () => {
      beforeWarm?.();
      requirePrivateBinding(kit, model, undefined, { warm: true });
    };
    beforeUse();
  }
  // warm starts an engine beside whatever runs: never on a GPU in use. serve and rollback are the engine itself.
  const warm = name === "warm" ? nextStep(["kit", "warm"], atDir(kit.dir), { model }) : null;
  if (warm) gpuGuard(machine, kit.manifest.order.gpu_count, env, warm, o.allowUnread);
  const f = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  if (name === "warm") requireKitGpu(kit, f, machine, "warm");
  if (name === "serve" && kit.uk.optimized) requireKnownCards(kit, f, machine);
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
  const out = { kit, fits: f, machine, argv, model, model_from, modelNotice, environmentNotice, dirArg: resolve(pathArg(dir)), kitOn: off === null ? null : { on: false, why: off }, ...(upgraded ? { stock: true as const } : {}), ...(unverified ? { unverified } : {}) };
  if (server && (o.run === false || (o.run === undefined && o.io.json))) return { ...out, run: null };
  if (name !== "warm") notBesideStarted(kit, out.dirArg, name, model, o.extra, d.system);
  const told = (line: string) => {
    if (!o.io.json) o.io.err(paintLines(line, colourOn(o.io.tty?.err === true)));
  };
  const open = server ? openToOthers(o.extra, d.env ?? process.env) : null;
  if (open) told(`${marks().going} ${open}`);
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
  const monitor = url === null || (await answers(url)) ? null : (beforeReady?: () => boolean) => watchKit(url, join(kit.dir, ".rightnow-serve.log"), (k, answered) => {
    event(o.io, { event: "kit", step: name, ...onData(k) });
    told(`${k.on === true && !k.part ? marks().done : marks().going} ${kitOnText(k, answered)}`);
  }, { ops: kit.uk.ops, limitMs: kit.uk.serve.ready_s * 1000, everyMs: d.healthMs, beforeReady });
  // A private watcher belongs to the new child under the kit lock, never to a
  // previous holder of the log or the port. Keep public monitoring unchanged.
  let watch = monitor && !kit.uk.private_model ? monitor() : null;
  const watchPrivate = monitor && kit.uk.private_model ? (check: () => boolean) => {
    watch = monitor(check);
    return watch;
  } : undefined;
  // A rollback says when stock answers, as a serve says when the kit is on. An address that answered before is another server's.
  const stockUrl = name === "rollback" ? healthUrl(kit.uk.serve, o.extra) : null;
  const stockWatch = new AbortController();
  if (stockUrl !== null && !(await answers(stockUrl))) void (async () => {
    const until = performance.now() + kit.uk.serve.ready_s * 1000;
    while (!stockWatch.signal.aborted && performance.now() < until) {
      if (await answers(stockUrl, { signal: stockWatch.signal })) {
        if (!stockWatch.signal.aborted) told(`${marks().done} Stock is on, without the kit.`);
        return;
      }
      await Bun.sleep(d.healthMs ?? 3_000);
    }
  })();
  const kitServes = name === "serve" && kit.uk.optimized && !upgraded;
  if (kitServes) told(BACK.server);
  try {
    const run = await runReserved(kit, step, host, d, env, warm, o.allowUnread, { io: o.io, lostLog: () => watch?.lostLog(), model, extra: o.extra, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, beforeUse, watchPrivate,
      ...(beforeWarm && !o.io.sessionWarm && { hangup: "ignore" as const }) });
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
    stockWatch.abort();
  }
}

const VERDICT_WORDS: Record<Verdict, string> = {
  verified: WORDS.verified!,
  below_our_measure: WORDS.below_speed!,
  not_comparable: "Shown on the run's page as reported by you: the verdict holds only on the GPU type, engine build and model files the kit was made for.",
  failed: "Recorded. Keep stock serving. The run page shows the next step.",
};

export const RECEIPT_LOST = "RightNow received the report. The verdict could not be saved in its usual place. Check the original run. Do not send this report again.";

export interface Verified extends Partial<EngineLines> {
  speed_warning?: "gpu_unread";
  kit_dir: string;
  run_id: string;
  ran: StepRun | null;
  fits: Fits;
  /** Local evidence only. A saved result never implies that this invocation measured anything. */
  verification_source?: "fresh" | "saved";
  verification_issue?: "report_mismatch" | "copy_unconfirmed";
  /** The verify program's own verdict and sentence, on this machine. The sentence is never sent. */
  program: { verdict: Verdict; why: string | null };
  body: VerifyBody;
  sha256: string;
  posted: boolean;
  /** A repeat Send found a prior reply for these exact saved result bytes. */
  already_posted?: true;
  /** A send may have reached the run, but the local check has no matching reply. */
  post_unconfirmed?: true;
  /** A local read found the exact original bytes. No permission to send is implied. */
  post_recovery?: "review_required";
  retry_after_s?: number;
  /** A reply was received, but could not be kept with this report. It must not be sent again automatically. */
  receipt_saved?: false;
  /** A different check is current now. This reply cannot authorize serving or switching it. */
  report_changed?: true;
  /** The server's verdict on the posted numbers. */
  verdict: Verdict | "unknown" | null;
  /** Why, in RightNow's closed word (verify/verdict.ts): null before a send, and where its answer named none. */
  reason: string | null;
  /** The model's folder the verify program read (null with --last). Read on this machine only, never sent. */
  model_folder: string | null;
  /** Whether the kit is an optimized one (its signed manifest.json's optimized): a stock kit has no op to turn on. Never sent. */
  optimized: boolean;
  /** A private kit (kit/uk.ts private_model): it names no model or revision. Present only then. Never sent. */
  private_model?: true;
  /**
   * The loads the kit's price was set on (its figures.priced_loads), and those this result did not measure: no row, or
   * no reading of stock, of the kit or of its gain, or explicitly unconfirmed on an optimized kit. null if absent:
   * nothing here changes. Numbers only, read on this machine; never sent (the body is built as before).
   */
  priced: { loads: number[]; missing: number[]; unconfirmed?: number[] } | null;
  /**
   * How much of the gain we measured this machine reached, at the load that reached least (verify/verdict.ts gainReached).
   * Only on an optimized kit that counts as verified here. Read on this machine, never sent.
   */
  gain_reached?: GainReached;
}

/**
 * The priced loads a verify result did not measure. A load counts only with both readings and the gain the program
 * computed from them: the CLI times and grades nothing, it only reads whether the program measured that load. [] when
 * the kit names no priced load.
 */
export function pricedMissing(priced: readonly number[] | null, loads: readonly LoadRow[], unconfirmed: readonly number[] = []): number[] {
  if (!priced) return [];
  return priced.filter((n) => {
    const l = loads.find((x) => x.in_flight === n);
    return unconfirmed.includes(n) || !l || l.gain === null || readingFigure(l.stock) === null || readingFigure(l.ours) === null;
  });
}

/** Why a verify does not count as verified on this machine (countsVerified): closed words. */
export type NotVerifiedWhy = "program" | "gpu_differs" | "engine_differs" | "priced_load_missing" | "server_differs" | "report_mismatch" | "copy_unconfirmed";

/**
 * Whether a verify counts as verified here, and if not, why: the kit's own program said verified (`program`), this
 * machine's GPU reads as the one the kit was made for (`gpu_differs`: another GPU, or one that was not read),
 * the current engine is confirmed for an optimized kit (`engine_differs`), it measured every load the kit was
 * priced on (`priced_load_missing`), and RightNow's verdict on the posted numbers, when
 * it gave one this CLI reads, says the same (`server_differs`). A verdict word this CLI does not know is not taken as a
 * no: the verdicts are a closed list, and a newer one is shown as it came. Deploy reads ready, update switches and kit
 * verify names the serve line only on a yes.
 */
export function countsVerified(v: Pick<Verified, "program" | "verdict" | "priced" | "verification_issue"> &
  { optimized?: boolean; fits: Pick<Fits, "gpu"> & Partial<Pick<Fits, "engine">> }): { ok: true; why: null } | { ok: false; why: NotVerifiedWhy } {
  if (v.verification_issue === "copy_unconfirmed") return { ok: false, why: "copy_unconfirmed" };
  if (v.program.verdict !== "verified") return { ok: false, why: "program" };
  if (v.fits.gpu !== "true") return { ok: false, why: "gpu_differs" };
  if ((v.priced?.missing.length ?? 0) > 0) return { ok: false, why: "priced_load_missing" };
  if (v.verification_issue) return { ok: false, why: "report_mismatch" };
  if (v.verdict !== null && v.verdict !== "unknown" && v.verdict !== "verified") return { ok: false, why: "server_differs" };
  if (v.optimized && v.fits.engine !== "true") return { ok: false, why: "engine_differs" };
  return { ok: true, why: null };
}

/** Loads as a person reads them: "8", "1 and 8", "1, 8 and 32". */
export function loadWords(loads: readonly number[]): string {
  return loads.length > 1 ? `${loads.slice(0, -1).join(", ")} and ${loads.at(-1)}` : String(loads[0] ?? "");
}

/** The load belongs to this report, never to the model, hardware or price. */
export function loadList(loads: readonly number[]): string | null {
  if (!loads.length) return null;
  return loads.length === 1 ? requestLoad(loads[0]!) : `${loadWords(loads)} requests at once`;
}

/** A mixed selection and an unread required capacity cannot establish where a kit fits. */
function requireKnownCards(kit: LocalKit, f: Fits, machine: Report): void {
  const why = uncertainGpu(f, machine);
  if (why) throw new CliError("kit_does_not_fit", "GPU fit could not be confirmed.", "machine",
    "Nothing was started. " + why, { data: { fits: f, made_for: kit.uk.fit } });
}

/** Only fresh measurements need the current device check. The saved result still reads with --last. */
function requireKitGpu(kit: LocalKit, f: Fits, machine: Report, step: "warm" | "verify" = "verify"): void {
  requireKnownCards(kit, f, machine);
  if (f.gpu !== "false") return;
  const o = kit.manifest.order;
  const data = { fits: f, made_for: kit.uk.fit };
  requireGpuCount(machine, o.gpu_count, data);
  const gpu = `${o.gpu_count}x ${o.gpu_name}`;
  throw new CliError("kit_does_not_fit", `The kit was made for ${gpu}, and this machine's GPU is another one.`, "machine",
    step === "warm" ? `Nothing was started. Select ${gpu} and check the kit again.`
      : `Nothing was measured: a verify counts only on the GPU the kit was made for. Run it on a Linux machine with ${gpu}. kit check names what was read here.`,
    { data });
}

/** The saved body describes the original machine. Keep today's probe and send decision local. */
type EngineGuidance = { engineCheck?: readonly string[] };
type FolderGuidance = { folderIssue?: "folder_changed" | "binding_missing" };
type LocalVerification = Verified & EngineGuidance & FolderGuidance & { gpuRead: boolean; shareable: boolean };

/** Keep a failed measurement reportable on a readable machine. A positive cannot prove a different installation. */
function canShareMeasurement(optimized: boolean, verdict: Verdict, fit: Fits): boolean {
  return !optimized || verdict !== "verified" || (fit.gpu === "true" && fit.engine === "true");
}

/** Numbers measured where no GPU was read are shown, never sent, and a kit key sends none: refused before hours of measuring, not after. */
function postMaySend(post: boolean, machine: Report, env: Env): void {
  if (post && kitKeySet(env)) {
    const denied = kitKeyOnly();
    throw new CliError(denied.code, denied.message, denied.exit,
      "This call sent nothing. Keep the key for a server in place. Ask a workspace owner about sharing.");
  }
  if (post && !machine.gpu) {
    throw new CliError("no_gpu", "This machine's GPU could not be read. Nothing was sent.", "machine", `Nothing was measured or sent. ${toolLeft(machine.gpu_tool)?.join(" ") ?? "Run rightnow doctor --json on the machine with the GPUs."} A verify that sends nothing (rightnow kit verify or rightnow deploy without --post) measures here, and its numbers stay here.`);
  }
}

/**
 * Under --post only: the kit's verify program crashed (it exited with an error, or ran past its time limit), so RightNow
 * is told with one closed word (kit/report.ts) before the CLI's own error is thrown as it is. Without a session nothing
 * is sent. The error, its exit and its data stay the same whatever the report's answer.
 */
async function reportCrash(crashed: boolean, post: boolean, runId: string, d: KitDeps, signal?: AbortSignal): Promise<void> {
  if (post && crashed) await sendReport(d.session ?? (() => current()), runId, "kit_verify_failed", { signal });
}

function checkVerificationActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CliError("call_cancelled", "The verification request was cancelled.", "stopped",
    "This command sent no verification report. Check the original kit and model folders with kit verify --last before deciding whether to continue.",
    { retry: false });
}

interface VerifyOptions {
  /** Check the original local deployment after warm-up and under the measurement lock. */
  afterWarm?: () => void;
  /** Only a separately requested foreground local check may replace an unresolved send. */
  preserveReport?: boolean;
  /** A saved read by Update can only use its original background verification. */
  currentAttempt?: () => boolean;
  /** Update rechecks this same result inside the home lock, after any slow machine probes. */
  selection?: { current?: () => boolean };
  /** Internal read for a deployment poll. Never reassign a legacy result to a folder. */
  resumeKit?: string;
  model?: string;
  post: boolean;
  last: boolean;
  allowUnread?: boolean;
  reportSha256?: string;
  retryReport?: boolean;
  reportWorkspace?: ReportWorkspace;
}

function checkReportChoice(o: VerifyOptions): void {
  if (o.reportWorkspace && (!o.last || !o.post || !o.model?.trim() || !o.reportSha256)) {
    throw usage("Workspace checks apply to a reviewed report only. Use --last, --post, --model and --report-sha256 together.",
      "To read the saved result locally, use --last with the original folders and omit both workspace options.");
  }
  if (o.retryReport && (!o.last || !o.post || !o.model?.trim() || !o.reportSha256)) {
    throw usage("--retry-report needs --last, --post, --model and --report-sha256.",
      "Review the saved check first. Only approve a retry when post_recovery is review_required.");
  }
  if (o.reportSha256 === undefined) return;
  if (!o.last || !o.post || typeof o.reportSha256 !== "string" || !/^[a-f0-9]{64}$/.test(o.reportSha256)) {
    throw usage("--report-sha256 needs --last, --post and the 64 lowercase hexadecimal characters from data.sha256.",
      "First review the saved report with --last. Send it only if you approve that exact report.");
  }
}

// Recognize the signed format before starting a check, even if there is no saved result.
// The files stay available for inspection, a manual rollback or a newer reader. Only a first version kit's check format
// can be one this CLI does not know: a second version kit's check is read in its own record (readRecordResult).
export function requireVerifyReader(kit: Pick<LocalKit, "uk">): void {
  if (kit.uk.needsNewReader) throw newReaderNeeded();
}

/** A conflicting history is never a request for deploy to start another measurement. */
export class OtherKitHistory extends CliError {}

/** The kit ID and the model revision alone cannot identify a local copy. An older
 * worker is evidence only for a result it actually finished in the named folder. */
function copyOfCheck(kit: LocalKit, kept = readVerifyModel(kit)): "same" | "different" | "unknown" {
  const worker = readDetached(kit);
  if (worker?.kit_dir != null && worker.kit_dir !== kit.dir) return "different";
  if (kept?.kit_origin !== undefined) return kept.kit_origin === verifyOrigin(kit) ? "same" : "different";
  if (!worker || worker.kit_dir !== kit.dir || worker.started_ms <= 0 || detachedAlive(worker) ||
      verifyUnfinished(kit) || (verifyOutTime(kit) ?? 0) < worker.started_ms) return "unknown";
  return "same";
}

const changedMeasurement = () => new CliError("verify_output_invalid", "The saved reply belongs to a different kit or model check.", "machine",
  "No report was sent by this command. Restore the original folders or run a new local check on idle GPUs.");

/** A fresh local check is a separate decision. Repeating a reporting command,
 * deploy or update never spends GPU time to find out whether a report arrived. */
export function checkNewVerification(kit: LocalKit): void {
  const dispatch = readVerifyDispatch(kit);
  const worker = readDetached(kit);
  const reply = readVerifyReply(kit);
  if (reply === "changed") throw changedMeasurement();
  if (!dispatch && !worker?.post) return;
  if (reply) return;
  const lost = (delay?: number) => hasVerifyOut(kit) ? lostDelivery(kit.manifest.run_id, delay)
    : reportUnavailable(kit.manifest.run_id, delay, true);
  // A dispatch for this copy survives a stale model or background worker.
  if (dispatch) throw lost(outstandingWait(dispatch));
  if (!worker || detachedAlive(worker) || copyOfCheck(kit) === "different") return;
  const end = detachedEnd(kit);
  const wrote = worker.started_ms > 0 && (verifyOutTime(kit) ?? 0) >= worker.started_ms && !verifyUnfinished(kit);
  if ((end || wrote) && detachedPostUnknown(end, worker.post)) {
    throw lost(end?.retry_after_s);
  }
}

function reportBusy(message: string, show: Next, pending = false): CliError {
  return new CliError("kit_busy", message, "refused",
    "This call sent nothing. When the other command finishes, check the saved report with " + nextLine(show, true),
    { next: [show], ...(pending && { data: { post_unconfirmed: true } }) });
}

export async function verifyCommand(dir: string, o: VerifyOptions, io: Io, d: KitDeps = {}, opened?: LocalKit): Promise<LocalVerification> {
  checkReportChoice(o);
  checkVerificationActive(io.signal);
  const reviewed = o.reportSha256;
  const kit = opened ?? (await openKit(dir, d.keys ?? KIT_KEYS));
  requireVerifyReader(kit);
  // This is the road to a verdict, a report and a switch: a second version kit's result gives none of them (kit verify
  // reads its numbers by recordVerify). Refused before anything runs.
  if (isRecordKit(kit.uk)) throw notJudged();
  if (!o.last) requireLinux(kit.manifest, d.platform);
  const delegated = o.preserveReport || (d.env ?? process.env)[DETACHED_ENV] === "1";
  const beforeMeasure = !o.last && (o.post || delegated || o.afterWarm) ? () => {
    checkNewVerification(kit);
    o.afterWarm?.();
  } : undefined;
  beforeMeasure?.();
  const host = await kitMachine(kit, d), env = o.last ? d.env ?? process.env : gpuEnv(host, d.env ?? process.env);
  const machine = kitDevices(host, env);
  checkVerificationActive(io.signal);
  if (!o.last || kitKeySet(d.env ?? process.env)) postMaySend(o.post, machine, d.env ?? process.env);
  const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  // On another GPU nothing is measured, whatever the model's folder: the numbers could never count here.
  if (!o.last) requireKitGpu(kit, fit, machine);
  const model = o.last ? null : modelFolder(o.model, d.env ?? process.env, kit.uk.model, !!kit.uk.private_model);
  if (model !== null) requireRevision(kit, model);
  // A folder with a file left out reads not comparable only after the whole measure: said before anything starts.
  if (model !== null) await requireModelFiles(kit, model, d.env ?? process.env, misfit(kit, fit, machine));
  // A private kit's folder that cannot match its selection: said before anything starts, as the files above.
  if (model !== null) requirePrivateFolder(kit, model);
  const install = fit.engine === "false" ? engineLines(kit, fit, machine) : null;
  // verify runs the engine twice on this machine's GPUs: never on one in use.
  const again = model !== null ? nextStep(["kit", "verify"], atDir(kit.dir), { model, post: o.post || undefined }) : null;
  if (again) gpuGuard(machine, kit.manifest.order.gpu_count, env, again, o.allowUnread);
  // The CLI a detached verify runs as has no terminal: a hangup does not stop its program (SIGINT and SIGTERM still do).
  const hangup = (d.env ?? process.env)[DETACHED_ENV] === "1" ? ("ignore" as const) : undefined;
  let ran: StepRun | null = null;
  // Known before the measure, so said before it: on another engine build the verify can only read not comparable.
  if (model !== null && !io.json) for (const line of engineText(kit.manifest.order, fit.engine, install?.engine_install)) io.err(line);
  if (model !== null) {
    try {
      ran = await runReserved(kit, "verify", host, d, env, again, o.allowUnread, { io, model, env, live: d.live, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, hangup, on: onOf(machine), beforeMeasure });
    } catch (e) {
      // Only this foreground measurement maps a terminal stop to exit 130.
      // A previous worker's failure keeps its own meaning.
      if (io.entry === "shell" && io.signal?.aborted && e instanceof CliError && e.code === "kit_step_stopped") {
        throw new CliError("call_cancelled", "Stopped verification before it finished.", "stopped",
          "This command sent no verification report. The partial result was discarded. Verify again only with permission on idle GPUs.",
          { retry: false });
      }
      await reportCrash(e instanceof CliError && verifyCrashed(e.code, e.data), o.post, kit.manifest.run_id, d, io.signal);
      throw e;
    }
  }
  let background: ReturnType<typeof detachedEnded> = null;
  let measuredOn = machine;
  if (o.last) {
    // A kept result is read only when no verify of the kit runs (it may be writing it) and one was written. A kit that
    // serves meanwhile is no reason to wait: serve never writes the result.
    checkLaunch(kit, o.model, d.env ?? process.env);
    if (verifyRunning(kit)) {
      if (o.post) throw busyCheck("A verification of this kit is still running.", kit, o.model, d.env ?? process.env);
      throw new CliError("kit_busy", "A verify of this kit is still running, so its result is not written yet.", "refused", `Read it again with --last when it ends. Its log: ${join(kit.dir, ".rightnow-verify.log")}`);
    }
    if (copyOfCheck(kit) === "different") {
      throw new OtherKitHistory("verify_not_run", "The saved verification does not confirm this kit folder.", "not_found",
        "Use the original kit and model folders. A new measurement needs approval and idle GPUs.");
    }
    if (o.currentAttempt?.() === false) throw new CliError("verify_not_run", "The verification changed during this update. Nothing was switched.", "not_found");
    try {
      background = detachedEnded(kit, kitKeySet(d.env ?? process.env));
    } catch (e) {
      // A verify started in the background without --post crashed: --last --post tells RightNow now. One started with
      // --post told it itself, when it crashed.
      const worker = readDetached(kit);
      const crashed = worker?.kit_dir === kit.dir && !worker.post && detachedEnd(kit)?.crashed === true &&
        (!worker.warm_ref || detachedPhase(kit) !== "warming");
      // Approval of a saved report never authorizes a later crash notification.
      if (reviewed === undefined && crashed && o.post) {
        postMaySend(true, machine, d.env ?? process.env);
        await reportCrash(true, true, kit.manifest.run_id, d, io.signal);
      }
      throw e;
    }
    if (!hasVerifyOut(kit)) throw noneKept(kit, o.model, d.env ?? process.env);
    // The verify that wrote it never said it finished (its CLI was killed hard): what it left is no result.
    if (background === "unfinished" || verifyUnfinished(kit)) {
      const next = [verifyNext(kit.dir, retryModel(kit, o.model, d.env ?? process.env))];
      throw new CliError("verify_not_run", "The last verify of this kit did not finish, so no result of it counts.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} again, on a GPU that is not serving.`, { next, data: { reason: "unfinished" } });
    }
  }
  // Keep the model record on both sides of the result read. A second check may have
  // completed in the same work folder, even with the same numeric report.
  let kept = readVerifyModel(kit);
  const copy = copyOfCheck(kit, kept);
  const historical = o.last && copy === "unknown";
  if (o.last && !historical) postMaySend(o.post, machine, d.env ?? process.env);
  const { measured: m, matches: consistent, bindingMissing, resultSha, unchanged: sameFile } = readVerifySnapshot(kit);
  const selected = o.last && o.model !== undefined ? resolveModel(o.model, d.env ?? process.env, kit.uk.model, !!kit.uk.private_model).folder : model;
  const measuredFolder = selected ?? kept?.folder;
  // A legacy result with no recorded model still goes through keptFor before it
  // can be used. Never approve a result recorded on a conflicting snapshot.
  if (o.last) requireRevision(kit, kept?.folder);
  const show = lastVerifyNext(kit.dir, measuredFolder);
  const changed = () => new CliError("verify_not_run", "The saved report has changed since it was reviewed.", "not_found",
    "Nothing was sent. Review the current report before deciding whether to share it. Run " + nextLine(show, true), { next: [show] });
  const unchanged = () => o.currentAttempt?.() !== false && !verifyRunning(kit) && !verifyUnfinished(kit) &&
    (historical || copy === "same") && copyOfCheck(kit, kept) === copy && JSON.stringify(kept) === JSON.stringify(readVerifyModel(kit)) && sameFile();
  if (!unchanged()) throw changed();
  if (o.last) {
    // A result kept under another GPU driver, engine or set of GPUs does not count here: each is part of what was
    // measured, and the numbers it gave are no longer this machine's. A part the record does not name (a CLI before
    // 2.6.17), or one not read now, is not compared.
    const moved = environmentChange(kept, machine);
    if (moved !== undefined) {
      const next = [verifyNext(kit.dir, retryModel(kit, o.model, d.env ?? process.env))];
      const Failure = historical ? OtherKitHistory : CliError;
      throw new Failure("verify_not_run", moved.message, "not_found",
        `Nothing was sent. Verify it again as this machine is now: ${nextLine(next[0]!)}, on a GPU that is not serving.`, { next, data: { reason: moved.reason } });
    }
    // Briefly missing probes must not rewrite a saved report. Keep the original
    // unknowns too. The live machine still controls eligibility and the GPU guard.
    if (kept) measuredOn = originalMachine(kept, machine);
    // --last with --model: the kept result counts only for the model folder it measured, at the same revision. One kept
    // for other weights, or one that does not say (a verify run by a CLI before 2.6.11), is no result for this folder.
    if (selected && !historical) {
      keptFor(kit, selected, undefined, o.resumeKit === undefined);
      // A legacy result at an exact pinned snapshot can acquire its first model record here.
      if (kept === null) kept = readVerifyModel(kit);
    }
  }
  if (o.selection) o.selection.current = () => unchanged() && !newerFailure(kit, selected ?? undefined);
  const body = buildVerify(kit, m, measuredOn);
  // A new reading cannot complete a measurement that never saw the GPU or
  // join an installed runtime's name to another runtime's measured version.
  // Keep old records without those fields readable and preserve confirmed receipts.
  const recorded = !o.last || kept?.hardware !== undefined;
  const order = kit.manifest.order;
  const positive = kit.uk.optimized && m.verdict === "verified";
  const legacy = !recorded && !kept?.engine;
  const observed = measuredOn.engine?.name === order.engine && measuredOn.engine.version === order.engine_version;
  const build = body.engine.name === order.engine && body.engine.version === order.engine_version;
  // A fresh private check may have taken hours. Re-read the selected directory before accepting it.
  // Saved checks with an explicit folder already require the same comparison in keptFor.
  const sameFolder = !kit.uk.private_model || o.last || m.verdict !== "verified" ||
    (!!model && kept?.folder === model && !!kept.print && kept.print === kitPrint(kit, model));
  // Only the fresh second reading can establish a change. A missing or conflicting
  // verifier reading cannot tell us which folder was checked.
  const folderIssue = !sameFolder && kept?.folder === model && kept.print ? "folder_changed"
    : !sameFolder || bindingMissing ? "binding_missing" : undefined;
  const matches = consistent && sameFolder && (!recorded || !!body.machine) &&
    (!positive || (legacy ? !measuredOn.engine || build : observed && build));
  const gpuRead = !!machine.gpu;
  const shareable = gpuRead && !!body.machine && matches && canShareMeasurement(kit.uk.optimized, m.verdict, fit);
  const sha256 = bodySha(body);
  if (reviewed !== undefined && reviewed !== sha256) {
    // Older reports could depend on the installed engine. Check whether that
    // field alone explains the difference, solely to choose the recovery hint.
    // Never send a reconstructed body or accept a different digest.
    if (legacy && !machine.engine && !historical && consistent &&
        reviewed === bodySha({ ...body, engine: { name: order.engine, version: order.engine_version } })) {
      const check = nextStep(["kit", "check"], atDir(kit.dir), { model: measuredFolder });
      throw new CliError("verify_not_run", "The engine build could not be confirmed for the reviewed report.", "not_found",
        `Nothing was sent. Check for ${order.engine} ${order.engine_version} on the original machine with ${nextLine(check, true)}. Then review the saved report again.`,
        { next: [check] });
    }
    throw changed();
  }
  const priced = reportLoads(kit, m.loads);
  // Another sender may publish its reply and remove the dispatch during this
  // read. Check for its final reply after observing the dispatch and send lock.
  const dispatch = readVerifyDispatch(kit, resultSha);
  if (o.post) checkVerifySend(kit, resultSha, show);
  const reply = readVerifyReply(kit, resultSha);
  const judged = reply === "changed" ? null : reply;
  const previous = reply ? null : dispatch;
  if (!unchanged()) throw changed();
  // Beside "verified": the least share of our gain that a load reached here, from the kit's signed figures.
  const withReached = (r: LocalVerification): LocalVerification => {
    const reached = kit.uk.optimized && countsVerified(r).ok ? gainReached(kit.uk.loads, m.loads) : null;
    return reached === null ? r : { ...r, gain_reached: reached };
  };
  const result = (posted: boolean, verdict: Verified["verdict"], reason: string | null = judged?.reason ?? null): LocalVerification => withReached({
    gpuRead, shareable,
    ...(kept?.speed_warning && { speed_warning: kept.speed_warning }),
    kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, fits: fit, program: { verdict: m.verdict, why: m.why },
    body, sha256, posted, verdict, reason: posted ? reason : null, model_folder: model, optimized: kit.uk.optimized,
    ...(kit.uk.private_model ? { private_model: true as const } : {}), priced, ...install,
    verification_source: ran === null ? "saved" : "fresh",
    ...(historical ? { verification_issue: "copy_unconfirmed" }
      : !matches || reply === "changed" || previous === "blocked" ? { verification_issue: "report_mismatch", ...(folderIssue && { folderIssue }) } : {}),
  });
  if (reply === "changed") {
    if (o.post) throw changedMeasurement();
    return result(false, null);
  }
  if (previous === "blocked") {
    if (o.post) throw lostDelivery(kit.manifest.run_id, undefined, undefined, o.reportWorkspace);
    return { ...result(false, null), ...uncertainPost(undefined) };
  }
  // A saved receipt says what happened then. It cannot establish which copy ran,
  // even when a person explicitly supplied this report's digest.
  if (historical) {
    if (judged) return result(true, known(judged.verdict));
    if (previous) return { ...result(false, null), ...uncertainPost(outstandingWait(previous)) };
    if (background?.post_unconfirmed) return { ...result(false, null), ...uncertainPost(background.retry_after_s) };
    return result(false, null);
  }
  const prior = (receipt: NonNullable<typeof judged>): LocalVerification => ({
    ...result(true, known(receipt.verdict), receipt.reason),
    ...(receipt.receipt_saved === false ? { receipt_saved: false } : {}),
    ...(o.post ? { already_posted: true } : {}),
  });
  // Require the reviewed digest even on a repeat. Reuse a matching local reply
  // before opening a session. Never replace a confirmed negative with a retry.
  if (judged) return prior(judged);
  // A matching receipt survives changes in the CLI or host. Otherwise match the child's exact outbound body.
  if (background?.posted) {
    if (background.sha256 !== sha256) {
      throw new CliError("verify_output_invalid", "The background check's verdict cannot be matched to this report.", "machine",
        "This command sent nothing. Run the check again on an idle GPU before using its result.");
    }
    const why = background.reason;
    const sent = result(true, known(background.verdict), typeof why === "string" && REASON_WORD.test(why) ? why : null);
    if (o.post) sent.already_posted = true;
    return background.receipt_saved === false ? { ...sent, receipt_saved: false } : sent;
  }
  if (!unchanged()) throw changed();
  if (previous || background?.post_unconfirmed) {
    const delay = previous ? outstandingWait(previous) : background?.retry_after_s;
    const recoverable = o.last && !!selected && !o.currentAttempt && !o.resumeKit && shareable &&
      !kitKeySet(d.env ?? process.env) && canRepeatReport(previous, body);
    if (!o.post || !shareable) return { ...result(false, null), ...uncertainPost(delay),
      ...(recoverable && { post_recovery: "review_required" as const }) };
    if (!recoverable || reviewed === undefined || !o.retryReport) {
      throw lostDelivery(kit.manifest.run_id, delay, undefined, o.reportWorkspace);
    }
  } else if (o.retryReport) {
    // A previously copied recovery command is never permission for a first send.
    throw new CliError("verify_not_run", "There is no saved delivery to retry for this report.", "not_found",
      "Nothing was sent. Review the saved check with " + nextLine(show, true), { next: [show] });
  }
  // A contradictory positive cannot be normalized into an apparently successful submission.
  if (!shareable) {
    // Only after ruling out mismatched files, incomplete readings and earlier sends.
    // A missing observation during verification cannot be filled by a later probe.
    const original = recorded && !measuredOn.engine;
    if (positive && consistent && sameFolder && body.machine && fit.gpu === "true" && fit.engine !== "false" &&
        !priced?.missing.length && (original || (matches && !machine.engine))) {
      const missing = "The engine build was not recorded during verification.";
      if (original && fit.engine === "true" && machine.os === "linux" && measuredFolder) {
        // A successful check cannot add missing evidence to the old result. A
        // saved path without --model has not passed keptFor in this call.
        return { ...result(false, null), engineCheck: [
          missing,
          `The installed build now matches ${order.engine} ${order.engine_version}.`,
          ...(selected ? [
            "Verify again with permission on idle GPUs. This command keeps the new result local.",
            nextLine(verifyNext(kit.dir, selected)),
          ] : [
            "Confirm the original model folder by reading the saved result with --model.",
            nextLine(show),
          ]),
        ] };
      }
      const check = nextStep(["kit", "check"], atDir(kit.dir), { model: measuredFolder });
      return { ...result(false, null), engineCheck: [
        original ? missing : "The current engine build could not be confirmed.",
        `This kit needs ${order.engine} ${order.engine_version}. Run this check in the container or virtual environment that serves the model.`,
        nextLine(check),
        original ? "Once the build matches, verify again with permission on idle GPUs." : "Once the build matches, read the saved result again with --last.",
      ] };
    }
    return result(false, null);
  }
  if (o.post) {
    const sendError = (e: unknown): never => {
      if (!(e instanceof CliError)) throw e;
      if (e.code === "call_cancelled" || e.code === "verify_not_run") throw e;
      if (e.code === "kit_busy") throw reportBusy(e.message, show, !!previous);
      if (e.data?.post_unconfirmed || e.code === "local_write" || isWorkspaceMismatch(e)) throw e;
      if (previous) throw lostDelivery(kit.manifest.run_id, outstandingWait(previous), undefined, o.reportWorkspace);
      // A denied upload must not offer the same write again. Keep the local review
      // in the hint only. A separate read can propose sharing again.
      if (e.code === "owner_only" || e.code === "kit_key_only" || e.data?.owner_only === true) {
        throw new CliError(e.code, e.message, e.exit,
          "Ask a workspace owner about sharing. Review the saved report locally with " + nextLine(show, true),
          { data: e.data });
      }
      // Recovery from a definite refusal is a local read. Only that read can offer a
      // new, separately approved Send of the exact report still present on disk.
      const path = `/optimizations/${kit.manifest.run_id}/verify`;
      const said = answeredNo(e, path) ? "RightNow did not record them." : e.data?.cause === "proxy" ? "Nothing reached RightNow." : "Nothing was sent.";
      const proxy = proxyStep(e);
      const wait = e.data?.retry_after_s;
      const pause = typeof wait === "number" ? `Wait ${wait} s before another send.`
        : e.code === "rate_limited" ? "Wait a minute before another send." : undefined;
      const review = measuredFolder ? "Review the saved report here. Get fresh approval before sharing it."
        : "The saved result has no confirmed model folder. Review it here before sharing.";
      const advice = e.code === "verify_invalid" ? upgradeAdvice() : actionAdvice(e);
      const lines = (json: boolean) => [
        `${said} The measured numbers are kept.`,
        !json && proxy ? proxy.step : advice,
        pause, review, nextLine(show, json),
      ].filter(Boolean).join("\n");
      const auth = e.exit === "auth" && e.hint ? "\n" + e.hint : "";
      throw Object.assign(new CliError(e.code, e.message, e.exit, lines(true) + auth,
        { next: [show], data: e.data, human: e.human, retry: false }), { person: lines(false) });
    };
    const session = await (d.session ?? current)().catch(sendError);
    // Authentication can wait on a person. A replacement while it waited is a
    // new review, never a network failure or permission to send other numbers.
    const beforeSend = () => {
      if (io.signal?.aborted && previous) {
        const read = readRun(kit.manifest.run_id, o.reportWorkspace);
        const wait = outstandingWait(previous);
        throw new CliError("call_cancelled", "Stopped the retry. This command could not confirm the earlier report.", "stopped",
          unconfirmedReport(read, wait), { data: uncertainPost(wait), next: [read], retry: false });
      }
      checkVerificationActive(io.signal);
      if (!unchanged()) throw changed();
      if (o.last && selected) {
        keptFor(kit, selected);
        if (!unchanged()) throw changed();
      }
    };
    return withVerifySend(kit, resultSha, show, async () => {
      beforeSend();
      // A second process could have received and saved an answer while we signed in.
      const saved = readVerifyReply(kit, resultSha);
      if (saved === "changed") throw changedMeasurement();
      if (!unchanged()) throw changed();
      if (saved) return prior(saved);
      if (!io.json && o.last && reviewed === undefined) io.err("Preparing this report for run " + kit.manifest.run_id + "\n" + JSON.stringify(body));
      // Recheck after a session refresh. After dispatch keep the actual answer
      // even when the caller has stopped waiting.
      const { reply, dispatched } = await deliverReport({ kit, session, result: resultSha, body, previous, beforeSend, current: unchanged,
        expected: o.reportWorkspace, timeoutMs: d.postMs ?? VERIFY_POST_MS }).catch(sendError);
      const word = reply?.verdict;
      const why = reply?.reason;
      const sent = result(true, known(word), typeof why === "string" && REASON_WORD.test(why) ? why : null);
      const expected = JSON.stringify(dispatched);
      const ownsReport = () => unchanged() && JSON.stringify(readVerifyDispatch(kit, resultSha)) === expected;
      try {
        if (await saveVerifyPosted(kit, word, resultSha, why, ownsReport) && ownsReport()) {
          try { saveVerifyDispatch(kit, null, ownsReport); } catch { /* The confirmed reply takes precedence. */ }
          return sent;
        }
      } catch { /* A local failure does not undo a confirmed send. */ }
      // The answer belongs to the original request even if its input file is
      // being replaced. It can never authorize the replacement or start Serve.
      const replaced = !ownsReport();
      try { finishVerifyDispatch(kit, dispatched, word, why); } catch { /* Retain the outstanding dispatch. */ }
      return { ...sent, receipt_saved: false, ...((replaced || !unchanged()) && { report_changed: true as const }) };
    });
  }
  return result(false, null);
}

/** Restore the measured values only. An older record may have no hardware field at all. */
function originalMachine(kept: Partial<VerifiedOn>, live: Report): Report {
  const [name, version] = kept.engine?.split(" ") ?? [];
  const engine = (name === "vllm" || name === "sglang") && version ? { name, version } as const : null;
  if (kept.hardware === undefined) return kept.engine ? { ...live, engine } : live;
  const cards = kept.gpus?.match(/^([1-9][0-9]{0,5}) x (.+)$/);
  const gpu = kept.hardware && cards ? {
    ...kept.hardware, driver: kept.driver ?? "unknown", count: Number(cards[1]), name: cards[2]!,
  } : null;
  return { ...live, engine, gpu };
}

/** What doctor read of this machine, as a verify keeps it beside its result (VerifyModel): each part null when not read. */
function onOf(m: Report): VerifiedOn {
  const driver = m.gpu !== null && m.gpu.driver !== "unknown" ? m.gpu.driver : null;
  return { driver, engine: m.engine !== null ? `${m.engine.name} ${m.engine.version}` : null,
    gpus: m.gpu !== null ? `${m.gpu.count} x ${m.gpu.name}` : null,
    hardware: m.gpu ? { vendor: m.gpu.vendor, memory_gb: m.gpu.memory_gb, runtime: m.gpu.runtime } : undefined };
}

/** Compare only known observations. A missing probe is not evidence of a change. */
export function environmentChange(kept: Partial<VerifiedOn> | null, machine: Report) {
  const moved = changedPart(kept, onOf(machine));
  if (!moved) return;
  const what = moved === "driver" ? "The GPU driver" : moved === "engine" ? "The serving engine" :
    moved === "runtime" ? "The GPU runtime" : "This machine's GPUs";
  return { reason: `${moved === "gpus" ? "gpu" : moved}_changed`,
    message: `${what} changed since this kit's last verify, so its result does not count here.` };
}

function changedPart(kept: Partial<VerifiedOn> | null, now: VerifiedOn) {
  if (!kept) return;
  for (const k of ["driver", "engine", "gpus"] as const) {
    if (kept[k] != null && now[k] !== null && kept[k] !== now[k]) return k;
  }
  const then = kept.hardware, here = now.hardware;
  if (!then || !here) return;
  if (then.vendor !== here.vendor) return "gpus";
  if (then.memory_gb && here.memory_gb && then.memory_gb !== here.memory_gb) return "gpus";
  if (then.runtime && here.runtime && then.runtime !== here.runtime) return "runtime";
}

/**
 * The kept verify measured `folder` (a real path) at its revision, with the same weights in it (modelPrint), or
 * verify_not_run (not_found, as no result for this folder): its next is the verify of this folder. data.reason says
 * which: other_model (another folder or revision, other weights put in that folder since, or a print an older CLI read
 * from fewer of its files) or model_unknown (the kept result names none: a verify run by a CLI before 2.6.11, and the
 * folder is not the snapshot of the revision the kit pins, in a Hugging Face snapshots folder: a folder that only bears
 * that revision's name is not).
 */
function keptFor(kit: LocalKit, folder: string, beforeSwitch?: { posted: boolean }, adopt = true): string {
  // Read where the result is read and where runStep wrote it: the work folder of this process's own environment.
  const kept = readVerifyModel(kit);
  const listed = modelListPaths(kit);
  const sameFolder = kept !== null && copyOfCheck(kit, kept) === "same" && kept.folder === folder && kept.revision === snapshotRevision(folder);
  // A print that could not be read whole is unknown: unknown is never the same weights, not even as another unknown.
  const now = sameFolder ? kitPrint(kit, folder) : null;
  if (sameFolder && kept.print !== null && now !== null && kept.print === now) return now;
  // A result a CLI before 2.6.11 kept names no folder at all. It counts once for the local snapshot of the very revision
  // the kit pins, the folder the kit's numbers hold for, while it holds every file of the kit's list, and from then on
  // names it.
  const pinned = kit.uk.model?.revision ?? null;
  if (adopt && kept === null && copyOfCheck(kit, kept) === "same" && !verifyModelPresent(kit) && pinned !== null && snapshotRevision(folder) === pinned &&
      modelFilesShort(kit, folder) === null && canAdopt(kit, folder)) {
    // Adopting an old result records its pinned folder, not a new measurement start.
    writeVerifyModel(ensureVerifyWork(kit), folder, listed, 0);
    const adopted = readVerifyModel(kit);
    if (adopted?.folder === folder && adopted.print !== null) return adopted.print;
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
  const state = beforeSwitch ? (beforeSwitch.posted ? "The numbers were sent. Nothing was switched." : "Nothing was switched.") : "Nothing was sent.";
  throw new CliError("verify_not_run", message, "not_found", `${state} Run ${nextLine(next[0]!)} first, on a GPU that is not serving.`, { next, data: { reason: kept === null ? "model_unknown" : "other_model" } });
}

/** A lost cache file cannot reassign a saved result while the home still names the old folder. */
function canAdopt(kit: LocalKit, folder: string): boolean {
  const h = readHome(dirname(kit.dir), "lookup");
  if (!h || h.run_id !== kit.manifest.run_id) return true;
  const name = basename(kit.dir);
  const slot = h.current === name ? "current" : h.previous === name ? "previous" : null;
  if (!slot) return true;
  const ref = slot === "current" ? h.current_model_ref : h.previous_model_ref;
  return !h.unreadable?.includes(slot) && (!ref || (ref.selection === selection(kit, folder) && ref.print === kitPrint(kit, folder)));
}

/** The exact signed kit and real model path. Shared homes never store a local folder name. */
function selection(kit: LocalKit, folder: string): string {
  return createHash("sha256").update(JSON.stringify([kit.manifest_sha256, folder])).digest("hex");
}

export function verifiedModelRef(kit: LocalKit, folder: string, result: Pick<Verified, "posted">): ModelRef {
  const layout = modelLayout(folder)?.digest ?? null;
  return { selection: selection(kit, folder), layout, print: keptFor(kit, folder, result) };
}

export interface ModelNotice {
  model_status: "different" | "unconfirmed";
  verify_line: string;
}

export function modelAdvice(kit: LocalKit, folder: string | null, status: ModelNotice["model_status"]): ModelNotice {
  return { model_status: status, verify_line: nextLine(verifyNext(kit.dir, folder)) };
}

/** An old file date alone can be clock skew. Real unfinished attempts have their own marker. */
export function uncertainFolder(kit: LocalKit, folder: string | undefined | null, kept = readVerifyModel(kit)): boolean {
  if ((kept || hasVerifyOut(kit)) && copyOfCheck(kit, kept) !== "same") return true;
  if (!kept || kept.folder !== folder || kept.started_ms <= 0) return false;
  const written = verifyOutTime(kit);
  if (written === null || !Number.isFinite(written)) return true;
  if (written >= kept.started_ms) return false;
  try {
    const r = readVerifySnapshot(kit);
    // The report has whole seconds. Do not round a later model marker down to meet it.
    const started = r.measured.started_utc && Date.parse(r.measured.started_utc);
    return !r.matches || !started || !Number.isFinite(started) || started < kept.started_ms || !r.unchanged();
  } catch (e) {
    if (e instanceof CliError) return true;
    throw e;
  }
}

export function modelWarning(n: ModelNotice, environmentNotice?: string): string {
  const why = environmentNotice ?? (n.model_status === "different"
    ? "The model or folder differs from the verified selection."
    : "The previous verification could not be confirmed for these files.");
  return `${why} Verify on an idle GPU before relying on the results. Run ${n.verify_line}`;
}

export function otherHomeModel(kit: LocalKit, folder: string): CliError {
  const next = verifyNext(kit.dir, folder);
  return new CliError("verify_not_run", "These model files or their folder differ from the ones verified for this kit.", "not_found",
    `Nothing was started or switched. Use the verified folder, or verify the intended model on an idle GPU with ${nextLine(next)} and run update again.`,
    { data: { reason: "other_model" }, next: [next] });
}

/**
 * Whether a kit may start on a model folder: "bound" when this kit's own verify passed on that folder and every file in it
 * prints as it did when that verify began, else why not, in closed words. not_verified: no verify of this kit is kept on
 * this machine (a first use). folder_unbound: a result or record is kept that cannot be tied to this copy of the kit and
 * this folder (a result with no record of its folder, a record that does not read, a check of another copy, a result
 * older than its record). other_folder: this kit's verify measured another folder. folder_changed: a file in the folder
 * changed, came or went since, or the folder could not be read whole. verify_unfinished: a verify of this kit runs now or
 * did not finish. verify_failed: the newest verify of this kit here did not pass (its own verdict, a priced load it did
 * not measure, RightNow's verdict, a result that does not match the kit). folder_unnamed (folder null, rightnow update
 * only): no folder was named and none could be told, while a verify of this kit is kept. Only this kit's own verify
 * binds: a verify of another kit, the kit in use before a switch too, never does, and neither does a home's saved
 * selection alone. Read on this machine only, never sent.
 */
export type OwnVerify = "bound" | "not_verified" | "folder_unbound" | "other_folder" | "folder_changed" | "verify_unfinished" | "verify_failed" | "folder_unnamed" | "not_judged";
export type Unverified = Exclude<OwnVerify, "bound">;

export function ownVerify(kit: LocalKit, folder: string | null): OwnVerify {
  const worker = readDetached(kit);
  const running = () => verifyRunning(kit) || verifyUnfinished(kit) || (!!worker && detachedAlive(worker));
  // A second version kit's kept result is read in its own record, and gives its numbers and no verdict: never bound.
  if (isRecordKit(kit.uk)) {
    if (running()) return "verify_unfinished";
    if (!hasVerifyOut(kit)) return "not_verified";
    try {
      readRecordResult(kit);
    } catch {
      return "verify_failed";
    }
    return "not_judged";
  }
  const kept = readVerifyModel(kit);
  if (!kept) return running() ? "verify_unfinished" : verifyModelPresent(kit) || hasVerifyOut(kit) ? "folder_unbound" : "not_verified";
  if (copyOfCheck(kit, kept) !== "same") return "folder_unbound";
  if (folder === null) return "folder_unnamed";
  if (kept.folder !== folder) return running() ? "verify_unfinished" : "other_folder";
  // The folder's print now beside the one this verify took, as a home's saved selection is compared (homeModelStatus):
  // "same" only when every file prints as it did and no newer check of this kit failed or is unfinished.
  const status = kept.print === null ? "unconfirmed" : homeModelStatus(kit, folder, { selection: selection(kit, folder), print: kept.print, layout: null });
  if (status === "same") return uncertainFolder(kit, folder, kept) ? "folder_unbound" : "bound";
  if (running()) return "verify_unfinished";
  if (!newerFailure(kit, folder)) return "folder_changed";
  try {
    return detachedEnded(kit) === "unfinished" ? "verify_unfinished" : "verify_failed";
  } catch {
    return "verify_failed";
  }
}

/** Why a kit may not start, as a person reads it. */
const UNVERIFIED_WORDS: Record<Unverified, string> = {
  not_verified: "No verify of this kit is kept on this machine.",
  folder_unbound: "The kit's saved verify cannot be tied to this kit folder and this model folder.",
  other_folder: "The kit's verify measured another model folder.",
  folder_changed: "A file in the model folder changed since the kit's verify.",
  verify_unfinished: "The kit's newest verify is still running or did not finish.",
  verify_failed: "The kit's newest verify did not pass on this machine.",
  folder_unnamed: "No model folder was named, and the kit in use has no verify that says which folder it serves.",
  not_judged: "The kit's verify result is read in its own measure record, and this CLI gives no verdict on it.",
};

/** For not_judged no verify helps: the next is stock, and the words say why. */
const NOT_JUDGED_STEP = "This CLI reads this kit's verify result as numbers and gives no verdict on it, so another verify would not change this.";

/**
 * Where an optimized kit's engine listens is the one choice after the double dash: --host and --port, as --host H or
 * --host=H. Any other word reaches the engine its serve.sh starts, and would change what serves from what its verify
 * measured (another folder, another tokenizer, other limits), so nothing starts. A value is the engine's to read: one
 * it cannot use stops it, and changes nothing it serves. A word after a bare flag that begins with a dash is a flag of its
 * own. Stock takes any words.
 */
function listenOnly(kit: LocalKit, folder: string, extra: readonly string[] = []): void {
  let ok = true;
  for (let i = 0; ok && i < extra.length; i++) {
    const flag = /^--(?:host|port)(=.*)?$/.exec(extra[i]!);
    ok = flag !== null;
    if (ok && flag![1] === undefined && i + 1 < extra.length && !extra[i + 1]!.startsWith("-")) i++;
  }
  if (ok) return;
  if (typedKey(extra)) throw usage("An optimized kit reads its key from the environment, not from a flag.",
    `Nothing was started. Set ${ENGINE_KEY} where the engine starts and leave --api-key out. The kit hands it to the engine and never prints it.`);
  throw usage("An optimized kit's engine takes only --host and --port after the double dash.",
    `Nothing was started. Its verify measured the kit as it ships, and any other word would change what serves. Give only --host and --port after the double dash. To run stock with these words instead:\n  ${serverLine("rollback", kit.dir, folder, extra)}`);
}

/** An optimized kit's serve start refused for want of its own verify on this folder (ownVerify). Stock stays open. */
export function unverifiedStart(kit: LocalKit, folder: string, why: Unverified, extra?: readonly string[]): CliError {
  const verify = verifyNext(kit.dir, folder);
  const stock = serverLine("rollback", kit.dir, folder, extra);
  // A process manager that runs as another user, or with another cache folder, reads none of a person's verify.
  const elsewhere = why === "not_verified" ? " A verify is kept in the cache folder of the user who ran it. Start the kit as that user, with the same XDG_CACHE_HOME, or verify it as this one." : "";
  const step = why === "not_judged" ? NOT_JUDGED_STEP : `Verify it on an idle GPU with ${nextLine(verify)}, then start it again.`;
  return new CliError("start_refused", `${UNVERIFIED_WORDS[why]} The kit was not started.`, "refused",
    `Nothing was started. An optimized kit serves only after its own verify passed on this model folder.${elsewhere} ${step}\nTo run stock instead, stop the existing server before reusing its port.\n  ${stock}`,
    { ...(why === "not_judged" ? {} : { next: [verify] }), data: { state: "withheld", ran: false, reason: why, stock_line: stock, ...modelAdvice(kit, folder, "unconfirmed") } });
}

/**
 * A switch of the kit home refused for want of that kit's own verify on this folder (ownVerify): `rightnow update` to a
 * newer kit, or `--back` to the kit before. Nothing was switched, and the kit in use keeps serving.
 */
export function unverifiedSwitch(kit: LocalKit, folder: string | null, why: Unverified, back = false): CliError {
  const verify = verifyNext(kit.dir, folder);
  const which = back ? "the kit before" : "the new kit";
  const then = back ? "go back again" : "run the update again";
  const step = why === "not_judged" ? NOT_JUDGED_STEP : why === "folder_unnamed"
    ? `Name the folder this kit home serves with --model and ${then}. If ${which} has no verify on that folder, verify it there first on an idle GPU with ${nextLine(verify)}`
    : `Verify ${which} on an idle GPU with ${nextLine(verify)}, then ${then}.`;
  return new CliError("start_refused", `${UNVERIFIED_WORDS[why]} Nothing was switched.`, "refused",
    `Nothing was switched. Running servers were left alone. A kit is switched to only after its own verify passed on this model folder. ${step}`,
    { ...(why === "not_judged" ? {} : { next: [verify] }), data: { state: "withheld", ran: false, reason: why, ...modelAdvice(kit, folder, "unconfirmed") } });
}

/** What a serve preview says when a start would be refused (ownVerify): nothing ran, why, and the verify first. */
function unverifiedPreview(why: Unverified, verifyLine: string, line: string): string {
  if (why === "not_judged") return ["Nothing ran. This is a preview.", UNVERIFIED_WORDS[why], "This kit serves only after its own verify passed on this model folder.", NOT_JUDGED_STEP].join("\n");
  return [
    "Nothing ran. This is a preview.",
    UNVERIFIED_WORDS[why],
    "This kit serves only after its own verify passed on this model folder. Verify it on an idle GPU first:",
    `  ${verifyLine}`,
    "Then this line starts it in the foreground:",
    `  ${line}`,
  ].join("\n");
}

function reportLoads(kit: LocalKit, loads: readonly LoadRow[]): Verified["priced"] {
  // A v2 check can carry numbers for a pair it explicitly did not confirm. Like judge, ignore
  // that flag for stock. Preserve older reports and kits that did not name priced loads.
  const pricedLoads = kit.uk.priced;
  const unconfirmed = kit.uk.optimized && pricedLoads
    ? pricedLoads.filter((n) => loads.some((l) => l.in_flight === n && l.confirmed === false))
    : [];
  return pricedLoads ? {
    loads: pricedLoads, missing: pricedMissing(pricedLoads, loads, unconfirmed),
    ...(unconfirmed.length ? { unconfirmed } : {}),
  } : null;
}

function known(word: unknown): Verdict | "unknown" {
  return VERDICTS.includes(word as Verdict) ? (word as Verdict) : "unknown";
}

/** An unchanged folder does not undo a later failed check. A missing local cache or
 * a check of another folder never changes the service manager's selection. */
export function newerFailure(kit: LocalKit, folder?: string): boolean {
  const kept = readVerifyModel(kit);
  if ((kept || hasVerifyOut(kit)) && copyOfCheck(kit, kept) !== "same") return true;
  if (!kept || (folder !== undefined && kept.folder !== folder)) return false;
  try {
    // A legacy check can acquire its model record after the result was written.
    if (verifyRunning(kit) || verifyUnfinished(kit)) return true;
    const background = detachedEnded(kit);
    if (background === "unfinished") return true;
    const { measured, matches, resultSha, unchanged } = readVerifySnapshot(kit);
    const judged = readVerifyReply(kit, resultSha);
    if (judged === "changed" || (!judged && readVerifyDispatch(kit, resultSha) === "blocked")) return true;
    const verdict = judged ? known(judged.verdict) : background?.posted ? known(background.verdict) : null;
    return !matches || measured.verdict !== "verified" || !!reportLoads(kit, measured.loads)?.missing.length ||
      (verdict !== null && verdict !== "unknown" && verdict !== "verified") || !unchanged() ||
      verifyRunning(kit) || verifyUnfinished(kit) || JSON.stringify(kept) !== JSON.stringify(readVerifyModel(kit));
  } catch (e) {
    if (e instanceof CliError) return true;
    throw e;
  }
}

/** Update and deployment previews never scan weight bytes or change a selection. */
export function homeModelStatus(kit: LocalKit, folder: string, expected: ModelRef): "same" | ModelNotice["model_status"] {
  const selected = selection(kit, folder) === expected.selection;
  if (!selected) return "different";
  if (kitPrint(kit, folder) === expected.print) return newerFailure(kit, folder) ? "unconfirmed" : "same";
  const layout = modelLayout(folder);
  return layout && expected.layout && layout.digest !== expected.layout ? "different" : "unconfirmed";
}

function withheldStart(kit: LocalKit, folder: string, extra?: readonly string[]): CliError {
  const verify = verifyNext(kit.dir, folder);
  const stock = serverLine("rollback", kit.dir, folder, extra);
  return new CliError("start_refused", "The model files could not be matched to the kit's signed file list. Nothing was started.", "refused",
    `Restore the intended model and verify on an idle GPU with ${nextLine(verify)}\nTo run stock instead, stop the existing server before reusing its port.\n  ${stock}`,
    { next: [verify], data: { state: "withheld", ran: false, stock_line: stock, ...modelAdvice(kit, folder, "unconfirmed") } });
}

/**
 * Whether a private kit's model folder is bound now: this kit's own verify passed and matched it to the files the order
 * selected (the kit's own private_folder.py hashed every one against files_sha256), and every file in it prints as it did
 * when that verify began (kitPrint). Only this kit's own kept verify binds, and only the folder it measured: a later verify
 * of this kit on another folder leaves no binding for this one, and neither does a lost verify cache, so a verify on this
 * folder is asked again. `ref`: the kit home's reference for this kit, if any, as `rightnow update` last saw the folder.
 * It says whether the folder changed since, never binds it alone: the folder's own verify may have failed after it. A
 * verification belongs to one kit and one folder: a verify of any other kit (the kit in use, an older kit of the same
 * run, a kit of the same selection) never binds it. "changed": this kit's verify bound this folder and a file in it was
 * changed, added or removed since; "unbound": no kept verify of this kit that passed binds it. A public kit reads
 * "bound": this is never asked of one.
 */
export function privateBinding(kit: LocalKit, folder: string, ref?: ModelRef | null): "bound" | "changed" | "unbound" {
  if (!kit.uk.private_model) return "bound";
  const now = kitPrint(kit, folder);
  let changed = !!ref && ref.selection === selection(kit, folder) && (now === null || now !== ref.print);
  const kept = readVerifyModel(kit);
  if (kept && kept.folder === folder && copyOfCheck(kit, kept) === "same") {
    if (now === null || kept.print !== now) changed = true;
    else if (!newerFailure(kit, folder) && !uncertainFolder(kit, folder, kept)) return "bound";
  }
  return changed ? "changed" : "unbound";
}

export function requirePrivateBinding(kit: LocalKit, folder: string, ref: ModelRef | null | undefined,
  operation: Parameters<typeof privateWithheld>[3]): void {
  const status = privateBinding(kit, folder, ref);
  if (status !== "bound") throw privateWithheld(kit, folder, status, operation);
}

/**
 * A private kit's step refused: its model folder changed since this kit's verify that bound it, or no verify of this kit
 * that passed bound it (privateBinding). Nothing was started. `update`: the newer kit's warm or the switch to it in
 * rightnow update, where nothing was switched. `back`: update --back's switch to the kit before, where nothing was
 * switched and the kit in use keeps serving. `warm`: kit warm, which names no stock line.
 */
export function privateWithheld(kit: LocalKit, folder: string, why: "changed" | "unbound", o: { extra?: readonly string[]; update?: boolean; back?: boolean; warm?: boolean } = {}): CliError {
  const verify = verifyNext(kit.dir, folder);
  const message = why === "changed"
    ? "The model folder changed since the verify that matched it to the files your order selected, so nothing was started."
    : "No verify of this kit that passed has matched this model folder to the files your order selected, so nothing was started.";
  const data = { state: "withheld", ran: false, reason: `folder_${why}`, ...modelAdvice(kit, folder, "unconfirmed") };
  if (o.back) {
    return new CliError("start_refused", message, "refused",
      `Nothing was switched. Verify the previous kit on this folder on an idle GPU with ${nextLine(verify)}\nReview both kit IDs before using --back again.`,
      { data, retry: false });
  }
  if (o.update) {
    return new CliError("start_refused", message, "refused",
      `Nothing was switched. Verify the new kit on this folder on an idle GPU with ${nextLine(verify)}, then run the update again.`, { next: [verify], data });
  }
  if (o.warm) {
    return new CliError("start_refused", message, "refused",
      `Verify this folder on an idle GPU with ${nextLine(verify)}, then warm the kit.`, { next: [verify], data });
  }
  const stock = serverLine("rollback", kit.dir, folder, o.extra);
  return new CliError("start_refused", message, "refused",
    `Verify this folder on an idle GPU with ${nextLine(verify)}, then start it again.\nTo run stock instead, stop the existing server before reusing its port.\n  ${stock}`,
    { next: [verify], data: { ...data, stock_line: stock } });
}

/** A change during the read, a read error, or incomplete signed coverage cannot
 * confirm a model. Read each listed file once. Never refresh a home on Serve. */
async function checkedModelPrint(kit: LocalKit, folder: string, expectedLayout: string | null | undefined, io: Io): Promise<string | null> {
  const files = signedModelFiles(kit);
  if (!files) return null;
  const paths = files.map(f => f.path);
  const covered = new Set(paths);
  const layout = modelLayout(folder);
  if (!layout || (expectedLayout && layout.digest !== expectedLayout) || layout.weights.some(p => !covered.has(p))) return null;
  if (!expectedLayout && existsSync(join(folder, "config.json")) && !covered.has("config.json")) return null;
  const print = modelPrint(folder, paths);
  if (!print) return null;
  if (!io.json) io.err("Checking the restored model against the signed file list. Large models can take several minutes.");
  try {
    for (const { path, bytes, sha256 } of files) {
      const file = join(folder, path);
      const info = statSync(file);
      if (!info.isFile() || (bytes !== null && bytes !== info.size) || await sha256File(file) !== sha256) return null;
    }
  } catch {
    return null;
  }
  return modelPrint(folder, paths) === print ? print : null;
}

/** Only an explicit update with the original selection can refresh its recorded print. */
export async function restoredModelRef(kit: LocalKit, folder: string, expected: ModelRef, io: Io): Promise<ModelRef | null> {
  if (!expected.layout || selection(kit, folder) !== expected.selection) return null;
  const print = await checkedModelPrint(kit, folder, expected.layout, io);
  return print ? { ...expected, print } : null;
}

/**
 * Why a verify gives no serve line (kit verify's data.serve_withheld): `other_folder` (--model or
 * MODEL names another folder than the one it measured), `weights_changed` (the weights in the folder it measured changed
 * since, could not be read whole, or were printed by an older CLI from fewer of their files: the reason says which),
 * `folder_unknown` (the result cannot be tied to a model folder),
 * `engine_changed` (a result read again after this machine's engine became another build than the one it measured: kit
 * serve would refuse, or serve stock).
 */
export type ServeWithheld = "other_folder" | "weights_changed" | "folder_unknown" | "engine_changed";

/**
 * The model folder a verified result's serve line names: the folder those numbers measured (this verify's, else the one
 * the kept result names, VERIFY_MODEL), checked again with keptFor, so the line serves the very weights that were verified.
 * One kept by a CLI before 2.6.11 names none: keptFor counts it once for the local snapshot of the revision the kit pins
 * (flag, environment, or the Hugging Face cache). A different folder selected by flag or environment withholds the line:
 * the person reads which folder was verified. Read on this machine only, never sent.
 */
function servedFolder(kit: LocalKit, measuredHere: string | null, given: string | undefined, env: Record<string, string | undefined>, adopt = true): { folder: string | null; withheld: ServeWithheld | null; reason: string | null; next: Next[] } {
  const measured = measuredHere ?? readVerifyModel(kit)?.folder ?? null;
  const input = modelInput(given, env);
  const named = knownModel(given, env, null)?.folder ?? null;
  const folder = measured ?? named ?? (input ? null : hfSnapshot(kit.uk.model, env));
  if (folder === null) {
    const next = [verifyNext(kit.dir, null)];
    return { folder: null, withheld: "folder_unknown", reason: `The verify result kept for this kit does not say which model folder it measured, so no serve line names one. Verify the folder you will serve: ${nextLine(next[0]!)}`, next };
  }
  try {
    keptFor(kit, folder, undefined, adopt);
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
    const next = e.next ?? [];
    return { folder: measured, withheld: e.data?.reason === "model_unknown" ? "folder_unknown" : "weights_changed", reason: `${e.message} Verify again before serving: ${nextLine(next[0] ?? verifyNext(kit.dir, folder))}`, next };
  }
  if (measuredHere === null && uncertainFolder(kit, folder)) {
    const next = [verifyNext(kit.dir, folder)];
    return { folder: null, withheld: "folder_unknown", next,
      reason: "The saved result cannot confirm which model folder was measured. Verify on an idle GPU with " + nextLine(next[0]!) };
  }
  // A saved read can still show its measurement. An unusable selector cannot authorize a serve line.
  if (input && !named) {
    return { folder, withheld: "other_folder", reason: `${input.source} does not name a usable folder. Check the verified folder with --model before serving.`, next: [] };
  }
  if (named !== null && named !== folder) {
    return { folder, withheld: "other_folder", reason: `The model folder named here (${named}) is another one, so no serve line is given.`, next: [] };
  }
  return { folder, withheld: null, reason: null, next: [] };
}

/** Where a next step asks for the model's folder when it is not known. */
const MODEL_ASK = "<model folder>";

/** The model's folder when one is known (flag, environment, or the Hugging Face cache's pinned snapshot), and where it came from. */
function knownModel(given: string | undefined, env: Record<string, string | undefined>, model: UkKit["model"]): { folder: string; from: ModelFrom } | null {
  try {
    return resolveModel(given, env, model);
  } catch {
    return null;
  }
}

/** What a step kit's model can be looked up by in a cache. A company's own has no name there, so only a folder says where it is. */
const namedModel = (kit: StepKit): UkKit["model"] => ownModel(kit.step.model) ? null : { repo: kit.step.model.repo, revision: kit.step.model.revision };

/** Do not turn a mistyped selection into a new verification of a previously measured folder. */
function retryModel(kit: LocalKit, given: string | undefined, env: Env): string | null {
  return knownModel(given, env, kit.uk.model)?.folder ??
    (modelInput(given, env) ? null : readVerifyModel(kit)?.folder ?? null);
}

const atDir = (dir: string) => ({ name: "dir", value: dir });
const warmNext = (dir: string, model: string | null) => nextStep(["kit", "warm"], atDir(dir), { model: model ?? MODEL_ASK });
const verifyNext = (dir: string, model: string | null | undefined, whole = false, sounds?: string, requests?: string, agreed?: string) => nextStep(["kit", "verify"], atDir(dir), { model: model === null ? MODEL_ASK : model, whole: whole || undefined, sounds, requests, agreed });
const NUMBERS_ONLY = "It takes the numbers of the model's words, not text";
/** What a line names for a program of theirs: nothing where the copy lies that the command finds by itself. */
const lineModel = (kit: StepKit, model: string | null): string | null | undefined => kit.step.model.theirs !== undefined && (model === null || model === kit.copy) ? undefined : model;
/** The same for a step kit: where the model hears, the line has a place for the person's own recordings, and for a kit that was judged on their requests one for those. */
const stepVerifyNext = (kit: StepKit, model: string | null, whole = false, sounds: string | null = null, rows: string | null = null, agreed?: string) => verifyNext(kit.dir, lineModel(kit, model), whole, kit.step.check.sounds ? sounds ?? SOUNDS_ASK : undefined, kit.step.check.rows ? rows ?? ROWS_ASK : undefined, agreed);

export const VERIFY_CACHE_HELP = "Use the same cache in each shell. On Linux, use an absolute path for XDG_CACHE_HOME or the default ~/.cache. On Windows, check LOCALAPPDATA.";

// A poll may omit an unspecified model, but must never lose an explicit selection.
function busyCheck(message: string, kit: Pick<LocalKit, "dir" | "uk">, model: string | undefined, env: Env): CliError {
  const folder = model ? knownModel(model, env, kit.uk.model)?.folder : undefined;
  if (model !== undefined && !folder) return new CliError("kit_busy", message, "refused",
    "Restore the original model folder before reading progress. This call sent nothing.");
  return reportBusy(message, lastVerifyNext(kit.dir, folder));
}

function checkLaunch(kit: Pick<LocalKit, "dir" | "manifest" | "uk">, model: string | undefined, env: Env): void {
  if (verifyClaimed(kit.manifest.kit_id)) throw busyCheck("The verification record is being updated.", kit, model, env);
}

/** verify_not_run, when no verify result of the kit is kept: its next is the verify of the model folder known here. */
function noneKept(kit: Pick<LocalKit, "dir" | "manifest" | "manifest_sha256" | "uk">, model: string | undefined, env: Record<string, string | undefined>): CliError {
  // Deploy interprets verify_not_run as an invitation to measure. Losing the
  // result after a send must never turn a status read into a second submission.
  if (hasVerifyDispatch(kit)) return reportUnavailable(kit.manifest.run_id, outstandingWait(readVerifyDispatch(kit)), true);
  checkLaunch(kit, model, env);
  const next = [verifyNext(kit.dir, knownModel(model, env, kit.uk.model)?.folder ?? null)];
  return new CliError("verify_not_run", "No saved result was found here for this copy of the kit.", "not_found", [
    "Nothing was sent. If you checked before, use the original machine and system account.",
    VERIFY_CACHE_HELP,
    "Retry this read with the original kit and model folders, without --post.",
    `Only with approval for a new check on idle GPUs, run\n${nextLine(next[0]!)}`,
  ].join("\n"), { next });
}

/** Polls and retries name the chosen folder so a later result for different weights cannot take its place (keptFor). */
export function lastVerifyNext(dir: string, model: string | undefined, digest?: string): Next {
  // Missing evidence gives a read-only review. Never send an unspecified replacement.
  const selected = model && digest && /^[a-f0-9]{64}$/.test(digest) ? digest : undefined;
  return nextStep(["kit", "verify"], atDir(dir), { model, last: true, post: selected ? true : undefined, "report-sha256": selected });
}
const serveNext = (dir: string, model: string | null) => nextStep(["kit", "serve"], atDir(dir), { model: model ?? MODEL_ASK });

const GRADE_WORDS: Record<string, string> = {
  exact: "exactly",
  envelope: "within an envelope, not exactly",
  differs: "differently",
};

/** The kit's answers to the check prompts are not at the grade it was sold at: said with the count, else null. */
function changedLine(b: VerifyBody): string | null {
  const p = b.ours?.parity;
  if (!p || p.grade === null || !(p.grade === "differs" || (b.sold_grade === "exact" && p.grade !== "exact"))) return null;
  const counted = p.prompts !== null && p.same !== null ? `, ${p.same} of ${p.prompts} check prompts the same` : "";
  return `Yes: with the kit the engine answered ${GRADE_WORDS[p.grade]}${b.sold_grade ? ` (sold ${b.sold_grade})` : ""}${counted}.`;
}

const NO_FIT = "Not judged: the kit says this machine is not the one it was made for, so its kernels never ran. rightnow kit check names the GPU and the engine it reads here.";
const INCOMPLETE_USE = "The engine did not run all of the kit's kernels here, so its answers say nothing about the ones it skipped.";
const allCalled = (e: VerifyBody["engaged"]) => e?.state === "on" && e.ops > 0 && e.ops_called === e.ops;

/**
 * What a program that says more than its numbers (rightnow-verify.v2) knew, in the order RightNow judges it (verify/verdict.ts
 * judge): an answer that changed beside a stock side that holds first, whatever ended the check; then why it ended. A side it
 * never came to is not an engine that did not serve. null: it ran whole and nothing of this applies.
 */
function knownLine(b: VerifyBody, optimized: boolean): string | null {
  const s = b.stock;
  if (s?.up && s.parity.grade === "exact") {
    if (s.under_load === "changed") return "Not comparable. Stock gave different answers during the load check.";
    if (b.engaged && b.engaged.state !== "on" && !b.engaged.fit_holds) return NO_FIT;
    const changed = changedLine(b) ?? (s.under_load === "same" && b.ours?.under_load === "changed" ? "Yes. The answers changed with the kit during the load check." : null);
    if (changed !== null) return changed;
    if (b.ours?.up && b.loads.some((l) => l.measured.gain !== null && lostWithKit(l))) {
      // Beside a verdict of failed: never "not judged".
      return `${b.ours.under_load === null ? "The answers were not compared under load: some" : "Some"} requests failed with the kit, and none failed without it at the same load.`;
    }
  } else if (s?.up && s.parity.grade !== null) return null;
  if (b.stopped === "time") return "Not judged: the check ran out of time before it had measured both. This says nothing against the kit. Run it again with nothing else on this GPU.";
  if (b.stopped === "cache") return "Not judged: the check could not confirm how the engine used its cache, so it stopped. This says nothing against the kit. Run it again.";
  if (!s) return "Not judged: the check stopped before it had tried the engine without the kit. Run it again.";
  if (!s.up) return "Not judged: the engine did not start here even without the kit. Get it serving without the kit first, then verify.";
  // A stock kit holds nothing of ours, so there is no second engine to ask about.
  if (!optimized) return s.parity.grade === null ? "Not judged: the check stopped before it had measured the engine. Run it again." : null;
  if (s.parity.grade !== null && b.ours?.up === false) return "The engine with the kit did not start here.";
  if (b.stopped === "start" && b.ours || s.parity.grade === null || (b.ours?.up && b.ours.parity.grade === null)) return "Not judged: the check stopped before it had measured both. This says nothing against the kit. Run it again.";
  if (!b.ours) return "Not judged: the check stopped before it had tried the engine with the kit. Run it again.";
  // A check that ran whole and whose engine left kernels of the kit unused: the same answers say nothing of them.
  if (!allCalled(b.engaged)) return INCOMPLETE_USE;
  return s.under_load === null || b.ours.under_load === null ? "Not judged. The answer comparison at the tested load is incomplete. Run the check again." : null;
}

/**
 * The parity, as a person reads it. `optimized` is the kit's own signed word: only a stock kit holds no op, so a result that
 * does not say whether an optimized kit's ops ran confirms nothing about the kit.
 */
function parityLine(b: VerifyBody, optimized: boolean): string {
  const s = b.stock;
  const o = b.ours;
  if (b.stopped !== undefined) {
    const said = knownLine(b, optimized);
    if (said !== null) return said;
  }
  if (!s?.up) return "Not read: the engine without the kit did not serve on this machine.";
  if (s.parity.grade !== "exact") return "Not comparable: the engine without the kit does not answer as stock did where we measured, so its answers are not the yardstick here.";
  if (!b.engaged) return optimized ? "Not read: this verify did not confirm the kit's kernels ran, so it does not confirm the kit. Keep stock serving." : "No: this kit holds no new kernel, so the answers are stock's.";
  if (optimized && b.engaged.state !== "on" && !b.engaged.fit_holds) return NO_FIT;
  if (!o?.up || o.parity.grade === null) return "Not read: the engine with the kit did not serve on this machine.";
  const sold = b.sold_grade ? ` (sold ${b.sold_grade})` : "";
  const counted = o.parity.prompts !== null && o.parity.same !== null ? `, ${o.parity.same} of ${o.parity.prompts} check prompts the same` : "";
  const changed = changedLine(b);
  if (changed !== null) return changed;
  if (optimized && !allCalled(b.engaged)) return INCOMPLETE_USE;
  // Only exact answers did not change. Within an envelope they did, inside it: never read as a no.
  if (o.parity.grade === "envelope") {
    return b.sold_grade === "envelope"
      ? `Within the envelope agreed for this run: with the kit the engine answered within it, not exactly as stock${counted}.`
      : `Yes, within an envelope: with the kit the engine did not answer exactly as stock${counted}, and this verify did not read the grade the run was sold at.`;
  }
  const loads = s.under_load === "same" && o.under_load === "same" && b.stopped === null &&
    b.loads.every(l => l.confirmed === true) ? loadList(b.loads.map(l => l.in_flight)) : null;
  const scope = loads ? `Checked with ${loads}.` : "The load for this answer check is unconfirmed.";
  return `No: with the kit the engine answered ${GRADE_WORDS[o.parity.grade]} as stock${sold}${counted}. ${scope}`;
}

function pct(gain: number | null): string | null {
  if (gain === null) return null;
  const p = Math.round((gain - 1) * 1000) / 10;
  return p === 0 ? "same" : `${p > 0 ? "+" : ""}${p}%`;
}

function sideTok(r: LoadRow["stock"]): string | null {
  const figure = readingFigure(r);
  return figure === null ? null : fmt(figure);
}

/** A verify that did not measure a load the kit was priced on, as a person reads it. */
export const pricedLine = (missing: readonly number[], unconfirmed = false): string =>
  `The kit was priced on ${loadWords(missing)} request${missing.length === 1 && missing[0] === 1 ? "" : "s"} at once, and this verify did not ${unconfirmed ? "confirm" : "measure"} ${missing.length === 1 ? "that load" : "those loads"}, so it does not count as verified here.`;

/** The kit's ops in use, as a person reads them: a part of the kit's ops called confirms only that part. */
function opsWords(e: VerifyBody["engaged"], optimized: boolean): string {
  if (!e) return optimized ? "not confirmed by this verify" : "none (a stock kit)";
  if (e.state === "on" && e.ops === 0) return "not confirmed by this verify";
  if (e.state === "on" && e.ops_called === 0) return "0 of " + e.ops + " called by the engine";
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
  /** A private kit with a warm step: its warm line, run once after its verify passed and before its serve line. */
  warm?: string;
}

function serveLines(s: ServeText): string[] {
  const out: string[] = [];
  if (s.folder !== null && s.withheld !== "weights_changed") {
    out.push(`Verified with ${s.folder}.` + (s.withheld === null && s.line !== null ? " Serve with these same weights." : ""));
  }
  if (s.withheld === null && s.line !== null) {
    if (s.warm) out.push("Warm it once first, after its verify passed:", `  ${s.warm}`);
    out.push("Start serving in this terminal:", `  ${s.line}`);
    if (s.health) out.push(`Wait for ${s.health} to answer. For an optimized kit, confirm it is on before moving traffic.`);
    if (s.rollback) out.push(`To go back to stock: ${s.rollback}`);
    out.push("These commands stay on this kit. To follow updates, use the kit home shown by rightnow update.");
  } else if (s.reason) out.push(s.reason);
  return out;
}

/** A private kit's verify could not bind the folder to its selection: said without a revision or a download. */
const PRIVATE_WEIGHTS_DIFFER = "The model folder did not match the files your order selected. Give a folder with exactly those files (no links, hidden files or other files), then verify again.";

export function verifyText(v: Verified & EngineGuidance & FolderGuidance & { gpuRead?: boolean; kitKey?: boolean }, next: readonly Next[] = [], serve: ServeText | null = null): string {
  const b = v.body;
  if (v.verification_issue === "copy_unconfirmed") {
    return [
      "Saved history for this kit ID. The copy was not recorded. This folder is unverified.",
      "This call measured and sent nothing." + (v.posted ? " The old report was already sent." : ""),
      ...(v.post_unconfirmed
        ? [unconfirmedReport(next.find(n => n.tool === "rightnow_run"), v.retry_after_s)]
        : ["With permission, verify the intended kit and model folders on idle GPUs.", ...next.map(n => "  " + nextLine(n))]),
    ].join("\n");
  }
  const engineCheck = v.engineCheck;
  if (v.verification_issue) {
    if (v.private_model && v.folderIssue) return [
      ...(v.ran === null ? ["Saved result. This call took no new measurements."] : []),
      v.folderIssue === "folder_changed"
        ? "The model folder changed or became unreadable during verification. Keep the selected files unchanged until the check finishes."
        : "This check could not confirm the model folder. Use the kit for this order on Linux with the exact files selected.",
      v.post_unconfirmed ? unconfirmedReport(next.find(n => n.tool === "rightnow_run"), v.retry_after_s)
        : v.posted ? "The original report was received. Do not send it again. Check the original run."
        : "Nothing was sent by this call. With permission, verify again on idle GPUs before serving.",
    ].join("\n");
    if (engineCheck) return [
      ...(v.ran === null ? ["Saved result. This call took no new measurements."] : []),
      ...engineCheck, "Nothing was sent by this call.",
    ].join("\n");
    return [
      v.ran === null ? "This saved result does not match this kit. This call took no new measurements." : "This result does not match this kit.",
      ...(v.priced?.missing.length ? [pricedLine(v.priced.missing, !!v.priced.unconfirmed?.length)] : []),
      v.post_unconfirmed ? unconfirmedReport(next.find(n => n.tool === "rightnow_run"), v.retry_after_s)
        : v.posted ? "The original report was received. Do not send it again. Check the original run."
        : "Nothing was sent by this call. Check the GPU and engine build, then verify again on an idle GPU.",
    ].join("\n");
  }
  const optimized = v.optimized === true;
  const parity = parityLine(b, optimized);
  const rows = b.loads.map((l) => optimized
    ? [String(l.in_flight), sideTok(l.stock), sideTok(l.ours), l.confirmed === false ? "not confirmed" : pct(l.gain), pct(l.measured.gain)]
    : [String(l.in_flight), sideTok(l.stock), l.measured.stock == null ? null : fmt(l.measured.stock)]);
  const lines = [
    ...(v.report_changed ? [
      "This reply cannot confirm the current saved check.",
      "RightNow received the original report. Do not send it again.",
      "The measurements and verdict below apply only to that original report.", "",
    ] : []),
    `Do our kernels change the answers on your GPUs? ${parity}`,
    ...(v.ran === null ? ["Saved result. This call took no new measurements."] : []),
    `The kit's kernels in use: ${opsWords(b.engaged, optimized)}.`,
  ];
  const differs = [v.fits.gpu === "false" ? "the GPU" : null, v.fits.engine === "false" ? "the engine build" : null].filter((x) => x !== null);
  if (differs.length) lines.push(`This machine differs from the one the kit was made for (${differs.join(" and ")}), so the ${!optimized ? "stock result" : v.ran === null ? "saved gain" : "gain here"} is not comparable to ours. kit check names both.`);
  else if (v.fits.gpu === "unknown") lines.push("This machine's GPU was not read, so this verify does not count as verified here. kit check names what was read.");
  else if (optimized && v.fits.engine === "unknown") lines.push(...(engineCheck ??
    ["The current engine build could not be confirmed. Check this kit on the serving machine before using the result."]));
  if (v.engine_install) lines.push(`Get the engine the kit was made for, then verify again where that engine runs:`, ...v.engine_install.map((l) => `  ${l}`));
  if (b.kit_files_differ > 0) lines.push(`${b.kit_files_differ} of the kit's files differ from what was shipped.`);
  if (b.weights && b.weights.state !== "same") lines.push(v.private_model ? PRIVATE_WEIGHTS_DIFFER
    : b.weights.state === "not_read" ? "The model's files were not read (pass --model)." : `${b.weights.differ} of the model's files are not the pinned revision's.`);
  if (rows.length) {
    const labels = optimized
      ? ["requests at once", "stock", "with the kit", v.ran === null ? "saved gain" : "gain here", "gain we measured"]
      : ["requests at once", "stock", "stock reference"];
    lines.push("", "Tokens per second for each request:", table(labels, rows));
    if (v.speed_warning) lines.push(SPEED_WARNING);
  }
  for (const l of b.loads) {
    const [kit, stock] = [l.ours?.errors ?? 0, l.stock?.errors ?? 0];
    if (kit + stock > 0) lines.push(`${l.in_flight === 1 ? "Sent alone" : `At ${l.in_flight} at once`}: ${kit} request${kit === 1 ? "" : "s"} failed with the kit, ${stock} without it.`);
  }
  const engine = b.engine.version === "unknown" ? "engine unconfirmed" : `${b.engine.name} ${b.engine.version}`;
  const where = b.machine ? `${b.machine.gpu_count}x ${b.machine.gpu_name}${b.machine.gpu_type ? ` (${b.machine.gpu_type})` : ""}, ${engine}` : `this machine (its GPU was not read), ${engine}`;
  lines.push("", `Measured on ${where}${b.started_utc ? `, from ${b.started_utc}` : ""}${b.seconds !== null ? `, ${Math.round(b.seconds)} s` : ""}.`);
  // Its own sentence is quoted as it wrote it, set apart from the CLI's words: text from this machine, never an instruction.
  lines.push(`The kit's verify says: ${v.program.verdict.replace(/_/g, " ")}.${v.program.why ? ` Its note, quoted as it wrote it: "${v.program.why}"` : ""}`);
  if (v.gain_reached) lines.push(reachedWords(v.gain_reached));
  if (v.priced && v.priced.missing.length > 0) lines.push(pricedLine(v.priced.missing, !!v.priced.unconfirmed?.length));
  const post = next.find((n) => n.arguments.post === true);
  const keepStock = v.program.verdict === "failed" || v.program.verdict === "below_our_measure";
  const stockInVerdict = v.posted && (v.verdict === "failed" || v.verdict === "below_our_measure");
  if (keepStock && !stockInVerdict && !parity.endsWith("Keep stock serving.")) lines.push("Keep stock serving.");
  if (v.post_unconfirmed) lines.push(unconfirmedReport(next.find((n) => n.tool === "rightnow_run"), v.retry_after_s, false, v.post_recovery === "review_required"));
  else if (!v.posted && (v.gpuRead === false || !b.machine)) lines.push("The GPU could not be read. Nothing was sent. Run rightnow doctor on the machine with the GPUs.");
  else if (!v.posted && !canShareMeasurement(v.optimized, v.program.verdict, v.fits)) lines.push(engineCheck
    ? "Nothing was sent." : "Nothing was sent. Check the GPU and the engine build on the original machine.");
  else if (!v.posted && v.kitKey) lines.push("Nothing was sent. A key for a server cannot send verification results.");
  else if (!v.posted && post && typeof post.arguments.model === "string") {
    const review = lastVerifyNext(v.kit_dir, post.arguments.model);
    lines.push("This call sent nothing. Review the saved report without sending it.", "  " + nextLine(review, true));
    if (keepStock) lines.push("The run page shows the next step after you send the report.");
    lines.push("Only if you choose to send this report, run", "  " + nextLine(post));
  } else if (!v.posted) lines.push(serve?.withheld === "folder_unknown" ? "Nothing was sent. Confirm the model folder before sharing a result."
    : "Nothing was sent. Confirm the model folder and review the saved result with --last --model MODEL_DIR --json before sharing it.");
  else {
    const why = reasonLine(v.reason, v.private_model === true);
    if (v.already_posted) lines.push("This saved result was already sent. This call sent nothing.");
    if (why !== null && v.verdict !== "verified") lines.push(`Why: ${why}`);
    if (v.verdict === "verified" && v.report_changed) lines.push("RightNow verified the original report.");
    else if (v.verdict === "verified" && !optimized) lines.push(WORDS.stock_kit!);
    else lines.push(v.verdict && v.verdict !== "unknown" ? VERDICT_WORDS[v.verdict] : "Posted. The verdict is on the run's page.");
    if (v.report_changed) {
      const read = next.find(n => n.tool === "rightnow_kit_verify" && n.arguments.last === true && !n.arguments.post);
      lines.push("Review the current check before serving.");
      if (read) lines.push("  " + nextLine(read));
      return lines.join("\n");
    }
    if (v.receipt_saved === false) lines.push(RECEIPT_LOST);
  }
  if (serve) lines.push(...serveLines(serve));
  return lines.join("\n");
}

const DIR_PARAM = { name: "dir", type: "string" as const, positional: true, required: true, description: "Exact kit folder from rightnow kit pull (kit-<id>) or its home for the current selection." };
const MODEL_PARAM = { name: "model", type: "string" as const, description: "The folder with the model's weights (else RIGHTNOW_MODEL_DIR, then MODEL). Read on this machine only, never sent." };
/** Warm and verify start an engine only on GPUs read as not in use: this starts them when the use could not be read. */
export const ALLOW_UNREAD_PARAM = {
  name: ALLOW_UNREAD_FLAG.slice(2),
  tool: "allow_unread_gpus",
  type: "boolean" as const,
  description: "Start even when GPU use is unclear. This includes failed GPU tools, unmatched visible devices or possible display use. Normally these return gpu_unread. Pass it only when no engine serves on these GPUs.",
};

/**
 * The engine line itself, from the kit folder: it serves this one kit and checks nothing. null for an optimized kit's own
 * program (serve.sh): that one serves only after its own verify passed on the model folder, unchanged since, which only
 * the CLI's line checks, at every start. Stock (serve-stock.sh) and a stock kit's program keep their line.
 */
function engineLine(r: StepOut): string | null {
  if (r.kit.uk.optimized && r.argv[1] === programArgv(r.kit, "serve")[1]) return null;
  const line = shellWords(r.argv);
  return `cd ${shellQuote(r.kit.dir)} && ${line.env}MODEL=${shellQuote(r.model)} ${line.words}`;
}

/** Follow updates only when the caller named the kit home. Keep an explicit child on the kit that was checked. */
export function lineHome(dirArg: string, kitDir: string): string {
  if (existsSync(join(dirArg, HOME_FILE)) && !existsSync(join(dirArg, MANIFEST_FILE))) return dirArg;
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

function serverLine(name: "serve" | "rollback", dir: string, model: string, extra?: readonly string[]): string {
  const line = shellWords(extra);
  const suffix = line.words ? ` -- ${line.words}` : "";
  return `${line.env}${shellQuote(selfBin())} kit ${name} ${shellQuote(dir)} --model ${shellQuote(model)} --run${suffix}`;
}

const KEY_NOT_SHOWN = `The key you typed is not shown. Set ${ENGINE_KEY} where the engine starts.`;

/** One sentence when the engine is about to answer other machines with no key set, and none otherwise. */
function openToOthers(extra: readonly string[] | undefined, env: Record<string, string | undefined>): string | null {
  const words = extra ?? [];
  // The engine takes the last one.
  const at = words.findLastIndex((w) => w === "--host" || w.startsWith("--host="));
  if (at < 0) return null;
  const host = words[at] === "--host" ? words[at + 1] ?? "" : words[at]!.slice("--host=".length);
  if (host === "localhost" || host === "::1" || /^127(?:\.\d{1,3}){3}$/.test(host)) return null;
  const keyed = !!env[ENGINE_KEY] || typedKey(words);
  return keyed ? null : `Anyone who can reach this machine's port can use this engine. Set ${ENGINE_KEY} where it starts to ask for a key.`;
}

/** What a kit can be found to be when its folder is not the one that RightNow signed. */
const NOT_AS_SIGNED: readonly string[] = ["kit_changed", "kit_signature_bad", "kit_key_unknown", "kit_manifest_invalid", "kit_folder_unsafe"];
const isFolder = (path: string): boolean => { try { return statSync(path).isDirectory(); } catch { return false; } };
/** The way back needs nothing of a kit, on any system and with any folder: what stops the kit's engine, then the person's own. */
function wayBack(dirArg: string, system?: StartSystem, away = false): { at: string; stop: string[]; steps: string[] } {
  const at = resolve(pathArg(dirArg)), places = [...new Set([at, dirname(at)])];
  const stops = places.flatMap((dir) => {
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { /* A folder that is gone holds no record. */ }
    return names.flatMap((n) => {
      const run = /^\.rightnow-deploy-([A-Za-z0-9_-]{1,64})\.json$/.exec(n)?.[1], on = run === undefined ? null : startedHere(dir, run, system);
      return run !== undefined && on ? [nextLine(stopLine(run, dir, on.instance))] : [];
    });
  });
  const steps = [stops.length > 0 ? "Stop the kit's engine, which this CLI started:" : `Stop the kit's engine ${away ? "on the machine that serves it" : "where it runs"}: Ctrl-C there, or your process manager.`, ...stops.map((l) => `  ${l}`), "Then start your own engine as you did before the kit. It needs nothing of this folder."];
  return { at, stop: stops, steps };
}
/**
 * Back to the engine as it was, with nothing of the kit's folder: no file of it is run or believed. What this CLI started is
 * named by its own record beside the kit, and the engine's own start line is the person's, as it was before the kit.
 */
function goBackWithout(dirArg: string, why: CliError | null, system?: StartSystem): Result {
  const { at, stop, steps } = wayBack(dirArg, system);
  return {
    command: "kit rollback",
    data: { kit_dir: at, ran: false, kit_used: false, ...(why ? { kit_state: why.code, why: why.message, ...(why.data && { found: why.data }) } : {}), stop_lines: stop, next_step: steps.join("\n") },
    text: [...(why ? [`${marks().failed} ${why.message}`, ...(why.code === "kit_not_ready" || why.data?.reason === "own_cache" ? [] : [why.code === "kit_not_found" ? NO_LIST : TAMPERED]), "Nothing of the kit is needed to go back, and nothing of it was run."] : ["This kind of kit changes nothing of your own server."]), ...steps].join("\n"),
  };
}
/** A path with no kit is a mistake to correct, never a success. Whoever wants off a kit still reads the way back, which needs none. */
function noKitToLeave(dirArg: string, why: CliError, system?: StartSystem): CliError {
  const { stop, steps } = wayBack(dirArg, system);
  return new CliError(why.code, why.message, why.exit, [why.hint ?? "", "To go back you need no kit folder.", ...steps].filter(Boolean).join("\n"),
    { next: why.next, data: { ...why.data, ran: false, stop_lines: stop, next_step: steps.join("\n") } });
}
/** A whole kit on a computer that cannot run it: nothing of it runs here, so nothing is stopped or fetched here either. */
function goBackElsewhere(kit: LocalKit, system?: StartSystem): Result {
  const { stop, steps } = wayBack(kit.dir, system, true), id = kit.manifest;
  const there = `On that machine rightnow kit rollback also gives the line that starts ${kit.manifest.order.engine} without the kit.`;
  return {
    command: "kit rollback",
    data: { kit_dir: kit.dir, run_id: id.run_id, kit_id: id.kit_id, ran: false, kit_used: false, runs_here: false, stop_lines: stop, next_step: [...steps, there].join("\n") },
    text: ["This kit runs only on Linux, so nothing of it runs on this computer.", ...steps, there].join("\n"),
  };
}

/** Out of the person's own program: the new lines choose the loader when the program starts. */
function leaveCall(kit: StepKit): Result {
  const program = programOf(kit);
  const steps = program ? [program.WAY_BACK] : [BACK.call, "With older lines that do not read this setting, load your model as before, without the kit's lines.", ...(kit.manifest.files.some(f => f.path === PACKAGES) ? ["Packages that you added for the kit stay until you take them away."] : [])];
  return { command: "kit rollback", data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, ran: false, kit_used: false, stop_lines: [], next_step: steps.join("\n") },
    text: [program?.NO_SERVER ?? "This kit has no server: your own program calls the model with it.", ...steps].join("\n") };
}

/** Out of the person's own engine: there is nothing to take away, only a word to leave out. What still holds the kernel is named and never stopped. */
function leaveEngine(kit: StepKit, e: StepEngine): Result {
  const now = atWork(kit.dir, e), held = [...now.processes, ...now.waiting], says = atWorkWords(now, e.name);
  const steps = [`Start your own ${e.name} without the word: your line as it was, with no PYTHONPATH of this kit in front${e.adds.length ? " and without the words that the kit added behind it" : ""}. There is nothing to uninstall.`,
    ...(held.length ? [`Started with the word, and running: ${held.join(", ")}. ${held.length === 1 ? "It keeps" : "They keep"} the kernel until you stop ${held.length === 1 ? "it" : "them"}.`] : [`${says[0]!.toUpperCase()}${says.slice(1)}.`])];
  return { command: "kit rollback", data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, ran: false, kit_used: now.processes.length > 0, ...now, stop_lines: [], next_step: steps.join("\n") }, text: steps.join("\n") };
}

const noServer = (kit: StepKit): CliError => new CliError("kit_not_ready", programOf(kit)?.NO_SERVER ?? "This kit has no server: it is a faster way for your own code to call the model.", "refused", "Nothing was started. rightnow kit check says what it is.", { retry: false, data: { reason: "no_server" } });

/**
 * `kit serve` and `kit rollback`. The engine runs here in the foreground only for a person: in a terminal, under systemd
 * with its output in the journal, or with --run (the line this gives carries it). Under --json, over MCP and in a shell
 * with no terminal (an agent's) nothing runs and the exact line comes back: an agent cannot start serving by accident.
 */
export async function serverKit(name: "serve" | "rollback", dir: string, o: { model?: string; second?: string; extra?: readonly string[]; io: Io; run?: boolean; resumeKit?: string; asRoot?: boolean; allowUnread?: boolean; agreed?: string }, d: KitDeps = {}): Promise<Result> {
  // An agent that always asks for JSON hears first that a kit is not as signed, and only then how a server is started.
  // The same for a kit that has no server at all: no way to ask leads to one.
  if (o.run === true && o.io.json && name === "serve") await openAnyKit(dir, d.keys ?? KIT_KEYS).then(k => { if (k.step && !k.step.step.serve && !k.step.step.engine) throw noServer(k.step); }, (e: unknown) => { if (e instanceof CliError && NOT_AS_SIGNED.includes(e.code)) throw e; });
  if (o.run === true && o.io.json) throw usage("--run cannot start the engine in JSON mode.",
    "Coding agents use JSON automatically. Remove --run for a preview. Only start the engine in your own Linux terminal outside the coding agent, without --json.");
  const env = d.env ?? process.env;
  // The way back is there for a kit that is not as signed most of all, so it never waits for the check of one.
  if (name === "rollback") {
    const kind = await openAnyKit(dir, d.keys ?? KIT_KEYS).catch((e: unknown) => {
      // Marks of ours with no kit that holds are as grave as a changed one. Any other folder without a kit is a wrong path.
      if (e instanceof CliError && e.code === "kit_not_found" && !marksWithoutKit(e)) throw noKitToLeave(dir, e, d.system);
      if (e instanceof CliError && [...NOT_AS_SIGNED, "kit_not_found", "kit_not_ready"].includes(e.code) && isFolder(resolve(pathArg(dir)))) return e;
      throw e;
    });
    if (kind instanceof CliError) return goBackWithout(dir, kind, d.system);
    if (kind.step) return kind.step.step.engine ? leaveEngine(kind.step, kind.step.step.engine) : kind.step.step.serve ? goBackWithout(dir, null, d.system) : leaveCall(kind.step);
    // Off Linux there is no engine of this kit to run, with --run or without. The way back is said all the same.
    if ((d.platform ?? process.platform) !== "linux") return goBackElsewhere(kind.kit, d.system);
  }
  const faster = await openStep(dir, d.keys ?? KIT_KEYS);
  if (faster) return serveStepKit(faster, o, d);
  if (o.asRoot) throw onlyNewKits();
  if (o.second !== undefined) throw noSecond();
  if (o.agreed !== undefined) throw notForThis();
  const here = !o.io.json && (o.run === true || (d.attached ?? (() => attachedHere(env)))());
  const r = await stepCommand(dir, name, { model: o.model, extra: o.extra, io: o.io, run: here }, d);
  const open = openToOthers(o.extra, env);
  if (!r.run) {
    if (o.resumeKit !== undefined && (r.kit.manifest.kit_id !== o.resumeKit || r.kit.dir !== dir || r.model !== o.model)) {
      throw new CliError("verify_not_run", "The checked kit or model changed during this poll.", "not_found");
    }
    const home = lineHome(r.dirArg, r.kit.dir);
    // The CLI's own line: it checks the kit (or the kit its home names) again at every start, then runs the engine.
    const line = serverLine(name, home, r.model, o.extra);
    // A private kit's engine runs only through the CLI's own line: it sets the offline names and makes the kit's caches
    // private to this user before the start (kit/local.ts privateStepEnv). No bare engine line is given for it.
    const priv = r.kit.uk.private_model !== undefined;
    const engine = priv ? null : engineLine(r);
    const port = servePort(r.kit.uk.serve, o.extra);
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
        ...(engine !== null ? { engine_line: engine } : {}),
        cwd: r.kit.dir,
        argv: maskWords(r.argv),
        // A private kit's names too, as its step gets them.
        env: { MODEL: r.model, ...privateStepEnv(r.kit, name) },
        model_from: r.model_from,
        ...r.modelNotice,
        port,
        health_url: healthUrl(r.kit.uk.serve, o.extra),
        // The kit's own health path (its manifest.json serve.health), so a start on another port asks the right one.
        health_path: r.kit.uk.serve.health,
        fits: r.fits,
        // Why a start of this kit would be refused: its own verify on this folder is needed first (ownVerify).
        ...(r.unverified ? { verify_needed: r.unverified } : {}),
        ...(name === "serve" ? onData(r.kitOn) : {}),
        ...(name === "serve" && r.kit.uk.optimized && { way_back: BACK.server }),
        ...install,
      },
      text: r.unverified && r.modelNotice ? unverifiedPreview(r.unverified, r.modelNotice.verify_line, line) : r.modelNotice ? [
        "Nothing ran. This is a preview.",
        modelWarning(r.modelNotice, r.environmentNotice),
        r.environmentNotice ? "After verification, use this command to start the kit in the foreground."
          : "After confirming the files, use this command to start the kit in the foreground.",
        `  ${line}`,
      ].join("\n") : [
        ...(o.io.json ? [] : ["Nothing ran: no terminal is attached here. Add --run to run the engine in this shell's foreground."]),
        "Run this where the engine should live (a terminal, or your process manager). It checks the kit again at every start:",
        `  ${line}`,
        ...(engine !== null ? ["Engine command for reference only. It skips the kit checks. Use the RightNow command above for restarts.", `  ${engine}`] : []),
        ...(typedKey(o.extra) ? [KEY_NOT_SHOWN] : []),
        ...(open ? [open] : []),
        ...(name === "serve" && r.kit.uk.optimized ? [BACK.server] : []),
        fitText(r.kit, r.fits, r.machine),
        ...(r.kitOn?.on === false ? [STAYS_OFF] : []),
        ...engineText(r.kit.manifest.order, r.fits.engine, install?.engine_install),
      ].join("\n"),
      ...(steps.length > 0 ? { next: steps } : {}),
    };
  }
  const back = name === "serve" && r.kit.uk.optimized && !r.stock ? BACK.ended : null;
  return {
    command: `kit ${name}`,
    data: { kit_dir: r.kit.dir, run_id: r.kit.manifest.run_id, ran: true, ...r.modelNotice, step: r.run, fits: r.fits, ...(name === "serve" ? onData(r.kitOn) : {}), ...(r.stock ? { served: "stock" } : {}), ...(back && { way_back: back }) },
    text: `The ${r.stock ? "stock engine (the kit was OFF for the engine build)" : "engine"} ${r.run.stopped ? "was stopped" : "exited"} after ${r.run.seconds} s. Its log: ${r.run.log}${back ? `\n${back}` : ""}`,
  };
}

const RUN_PARAM: Param = {
  name: "run",
  type: "boolean",
  mcp: false,
  description: "Run in the foreground without a terminal, as a process manager does. Keep the supplied flag. Incompatible with --json and MCP.",
};

const AS_ROOT_PARAM: Param = {
  name: "as-root", type: "boolean", mcp: false,
  description: "In a root shell, run the kit's own programs as root. Without it they run as an ordinary user. Unavailable over MCP.",
};
const SECOND_PARAM = { name: "second", type: "string" as const, description: "Give the second model folder once if kit check requests it. Files are matched by content." };
const SOUNDS_PARAM = { name: "sounds", type: "string" as const, description: "If kit check requests recordings, use a folder with a subfolder per language, such as en. Use 16-bit WAV files at least two seconds long. They never leave this machine. Only the kit check reads them. Reports omit them." };
const OWN_PARAMS = [
  { name: "requests", type: "string" as const, description: "Compare the kit and original on your examples. See rightnow kit check for accepted files. Supply a folder of pictures, texts or what else the model reads, or the original file with one request per line if used for judging. Examples, names and answers never leave this machine. Nothing about them is sent. Results count passes and failures." },
  { name: "table", type: "string" as const, description: "With --requests, write a new .csv with example number, result and both times. Never overwrites a file." },
  { name: "table-names", type: "boolean" as const, description: "Include example names in --table. By default, use numbers in filename order." },
];
/** The look beside a server that the person runs already. No command has them while it is closed. */
const BESIDE_PARAMS = [
  { name: "beside", type: "string" as const, description: "Compare with a local server such as http://127.0.0.1:8000. It keeps running and receives synthetic requests. The first call returns data.ask without contacting it. No figure from this first look is sent." },
  { name: "key-from", type: "string" as const, description: "With --beside, give the variable name holding the server key, never the key." },
  { name: "yes", type: "boolean" as const, mcp: false as const, description: "Skip the --beside question only in your own terminal. Agents use --agreed." },
  { name: "agreed", type: "string" as const, description: "Agent only. For --beside or an answers-only check on a busy GPU, ask the first call's question. After approval, use its agreed code once within 24 hours." },
];
const noSecond = () => usage("This kit needs no second model, so --second has nothing to name.", "Nothing was started. Leave it out.");
const onlyNewKits = () => usage("--as-root is not for this kit: it starts as this shell's own user.", "Nothing was started. Leave --as-root out.");

function serverWords(name: "serve" | "rollback"): Command {
  const what = name === "serve" ? "the engine with the kit (serve.sh)" : "an older kit's stock engine (serve-stock.sh)";
  return {
    words: ["kit", name],
    summary: `Recheck the kit and run ${what} in the foreground. Ctrl-C stops it. Pass engine arguments after a double dash. JSON and MCP only preview the process manager command. Without a terminal, use --run to start it.` +
      (name === "serve" ? " An optimized kit needs a pass on the same unchanged model folder. Otherwise the preview asks for verification and startup stops with exit 3. After an engine upgrade where the kit ran before, --run announces and serves stock. That engine accepts only --host and --port after the double dash. Its preview omits the unchecked engine line. A kit server for text or chat accepts --port N, --best-word, --name NAME and --page https://a.site. See serve.takes in kit check, then data.base_url, data.model_name and data.try. If the model folder changes, startup checks the signed file list when available. Incomplete checks and mismatches stop startup with exit 3. Some kit servers allow a person to approve startup without verification. Show data.ask and give them data.line to confirm in their terminal. File, GPU and memory checks still apply." : " For data.kit_kind step, only print how to return to your server or code. Nothing starts or changes."),
    params: [DIR_PARAM, MODEL_PARAM, RUN_PARAM, ...(name === "serve" ? [AS_ROOT_PARAM, SECOND_PARAM, { ...ALLOW_UNREAD_PARAM, mcp: false as const }, AGREED_PARAM] : [])],
    booleans: [RUN_PARAM.name, ...(name === "serve" ? [AS_ROOT_PARAM.name, ALLOW_UNREAD_PARAM.name] : [])],
    readOnly: false,
    changesMachine: true,
    engineArgs: true,
    async run(p: Parsed, io) {
      only(p, ["model", RUN_PARAM.name, ...(name === "serve" ? [AS_ROOT_PARAM.name, SECOND_PARAM.name, ALLOW_UNREAD_PARAM.name, AGREED_PARAM.name] : [])]);
      return serverKit(name, positional(p, 2, "kit folder"), { model: str(p, "model"), second: str(p, SECOND_PARAM.name), extra: p.rest, io, run: bool(p, RUN_PARAM.name), asRoot: bool(p, AS_ROOT_PARAM.name), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), agreed: str(p, AGREED_PARAM.name) });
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

// A known different Hugging Face snapshot is the same mismatch that deploy reports.
// A plain folder has no known revision and still needs the kit's weights check.
export function requireRevision(kit: LocalKit, folder: string | undefined): void {
  const revision = kit.uk.model?.revision;
  if (!revision || !folder || modelMatches(kit.uk.model, folder) !== "false") return;
  throw new CliError("model_revision_differs", "That model folder holds another revision than the one the kit pins.", "usage",
    "Use --model to give the folder for revision " + revision + ". Check it with rightnow kit check first.",
    { data: { run: kit.manifest.run_id, kit_dir: kit.dir, model_dir: folder, revision } });
}

/** A row and the rows that carry on its value under it: a continuation row has no key. */
type Row = readonly [string, string | null];

/** Leave a long input name or the README notice whole by shortening the space after the label. */
function stepRows(pairs: Row[], sizes: string[]): string[] {
  const long = new Set(sizes.filter(l => l.length > 62));
  return styleRows(pairs, "  ", (prefix, value) => (long.has(value) ? prefix.slice(0, 80 - value.length) : prefix) + value);
}

/** What stands beside a line that gets a model, in the width of the rows. */
const helpRows = (hf: HfStart): Row[] => hf.help === null ? [] : fitHint(hf.help, 62).split("\n").map(l => ["", l]);
/**
 * The model the kit was made for and its weights here, as kit check's rows. Where the weights are not here, or are another
 * revision's, the rows name the line that gets the revision the kit pins: RightNow never downloads weights itself.
 */
function modelText(model: UkKit["model"], found: { folder: string; from: ModelFrom } | null, matches: State, short: ModelFiles | null, hf: HfStart, line = downloadLine(model, hf.start)): Row[] {
  const out: Row[] = [], help = helpRows(hf);
  if (model) out.push(["model", model.repo], ["revision", model.revision]);
  if (found) {
    out.push(["weights", `${found.folder}${found.from === "hf_cache" ? " (the Hugging Face cache)" : ""}`]);
    if (matches === "true") out.push(["", "the folder name matches the revision. The weights may differ."]);
    if (matches === "false") {
      out.push(["", "that folder is another revision than the one the kit pins"]);
      if (line !== null) out.push(["", "get the pinned one with this line (it prints its folder):"], ["", line], ...help);
    }
    if (short) out.push(["", `that folder ${shortWords(short)}`]);
  } else if (model && line !== null) {
    out.push(
      ["weights", `not found here. This kit needs ${model.repo} at revision ${model.revision}.`],
      ["", "RightNow does not download the weights. This line does, and"],
      ["", "prints the folder to pass with --model:"],
      ["", line],
      ...help,
    );
  } else if (model) {
    out.push(["weights", "not found here, pass --model MODEL_DIR for the local snapshot"]);
  }
  return out;
}

/** Which model a kit is for, and nothing of its weights: for a machine that cannot run the kit. */
const whichModel = (u: UkKit): Row[] =>
  u.private_model ? [privateModelText(u.private_model, null, null)[0]!] : u.model ? [["model", u.model.repo]] : [];

/** The same for a company's own model in a step kit: nobody can fetch it by what the kit calls it (kit/step-model.ts). */
const ownModelText = (called: string, folder: string | null): Row[] => [
  ["model", `your own, which this kit calls ${called}`],
  ["", "It knows its files by what is in them, and holds no name"],
  ["weights", folder ?? "pass --model with its folder, in the version the run was given"],
];
/** What a kit says that was measured with plain files, and how they are made here. `saved`: the folder given holds what they are made from. */
function plainText(kit: StepKit, folder: string | null, saved: boolean): Row[] {
  if (!kit.step.model.read) return [];
  const rows: Row[] = [["plain files", "measured with files made from what the model's owner saved"], ["", "in an older form, which is a program and runs when opened"]];
  if (folder !== null && !saved) return rows;
  return [...rows, ["", saved ? "make them once, then pass NEW_DIR with --model:" : "make them once from that folder, then --model is NEW_DIR:"], ["", plainLine(kit, saved ? folder : null)], ...plainNeeds(kit).map((l): Row => ["", l])];
}
/** How much memory of a GPU, in GB with one decimal and never too little. */
const roomWords = (bytes: number): string => `${(Math.ceil(bytes / 1e8) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 })} GB`;
/** The machine it was measured on. How fast its processor is, and how long a launch on its GPU takes, decide a part of a gain. */
const machineText = (m: MeasuredOn): Row[] => [
  ["measured on", `a machine with ${fmt(m.cores)} processor core${m.cores === 1 ? "" : "s"}`],
  ["", `one core took ${m.core_ms} ms for the digest of 100 million bytes`],
  ...(m.launch_us === null && m.round_us === null ? [] : [["", `a GPU launch took ${[m.launch_us === null ? null : `${m.launch_us} microseconds`, m.round_us === null ? null : `${m.round_us}${m.launch_us === null ? " microseconds" : ""} with its answer`].filter(w => w !== null).join(", ")}`]] as Row[]),
  ["", "On a machine with other numbers the gain can be another one"],
];

/**
 * A private kit's model, as kit check's rows: the kit names no repository and no revision, only its selection, and the
 * engine serves it under the alias. The weights are the person's own folder of the files their order selected: no cache
 * holds them and RightNow downloads nothing.
 */
function privateModelText(p: NonNullable<UkKit["private_model"]>, found: { folder: string; from: ModelFrom } | null, problem: SelectionProblem | null): Row[] {
  return [
    ["model", `your own files, selection ${p.alias}`],
    ["", "the kit names no repository"],
    ["", `the engine serves it as ${p.alias}`],
    ...(found ? [["weights", found.folder]] as Row[] : [["weights", "pass --model with the folder of the files"], ["", "your order selected"]] as Row[]),
    ...(problem ? [["", `that folder ${selectionWords(problem, true)}`]] as Row[] : []),
    ["", "real files only: no links, hidden files or empty folders"],
  ];
}

/** What a verify needs here, as kit check's row: its free GPUs, and how many are free now, when read. This form of a kit names no length of its test, so none is said. */
function verifyNeeds(kit: LocalKit, m: Report): string {
  const need = kit.manifest.order.gpu_count;
  const free = m.free_gpus ? ` (${m.free_gpus.length} free now)` : "";
  return `needs ${need} free GPU${need === 1 ? "" : "s"}${free}`;
}

const WITH_KIT = { better: "better with the kit", worse: "worse with the kit", same: "the same" } as const;

/** A load of a second version kit, in its record's own words: its load kind, then the value (batch_items 64). */
const recordLoad = (metric: Pick<Metric, "load">, value: number): string => `${metric.load.kind} ${value}`;

/**
 * One load's figures of a second version kit, as written (never rounded): stock's, then the kit's, judged only where the
 * record says which way is better, then the gain the kit wrote, as it wrote it.
 */
function recordFigures(metric: Metric, load: number, stock: number | null, ours: number | null, optimized: boolean, gain: number | null = null): string {
  const judged = optimized ? withKit(metric, stock, ours) : null;
  return [
    `${recordLoad(metric, load)}: stock ${stock ?? "not given"}`,
    ...(optimized ? [`with the kit ${ours ?? "not given"}${judged === null ? "" : ` (${WITH_KIT[judged]})`}`] : []),
    ...(gain === null ? [] : [`gain ${gain} as the kit wrote it`]),
  ].join(", ");
}

/** A second version kit's metric as rows: its unit and which way is better, then the statistic and the load it was taken at. */
function metricRows(metric: Metric): Row[] {
  const taken = `${metric.statistic === null ? "" : `${metric.statistic}, `}${recordLoad(metric, metric.load.value)}`;
  return [["measures", metricWords(metric)], ["", `taken as ${taken}`]];
}

/**
 * A load's gain as a person reads it, cut to two places as the run's page cuts it and never rounded up. A kit writes its
 * gain rounded (1.0686), and its two figures say the same closer (382.28 beside 357.74 is 6.85, not 6.86): where they
 * agree with it the lower of the two counts. Null where the kit measured none.
 */
function gainPercent({ gain, stock, ours }: UkKit["loads"][number]): number | null {
  if (gain === null || !Number.isFinite(gain)) return null;
  const read = stock !== null && ours !== null && stock > 0 ? ours / stock : gain;
  const by = Math.abs(read - gain) <= 0.0001 ? Math.min(read, gain) : gain;
  return by > 1 ? Math.floor(Number(((by - 1) * 10_000).toFixed(6))) / 100 : null;
}

/** What a first version kit brought in RightNow's own measurement: one row while every load says the same, else one for each. */
function gainRows(u: UkKit): Row[] {
  if (!u.optimized || isRecordKit(u)) return [];
  const read = u.loads.flatMap((l) => { const by = gainPercent(l); return by ? [{ by, at: requestLoad(l.in_flight) }] : []; });
  if (read.length === 0) return [];
  const same = read.length === u.loads.length && read.every((r) => r.by === read[0]!.by);
  const says = same ? [`${read[0]!.by}% faster than the same engine without the kit`] : read.map((r) => `${r.by}% faster with ${r.at}`);
  return [...says.map((s, i): Row => [i === 0 ? "gain" : "", s]), ["", "measured by RightNow on the GPUs it is made for"]];
}

/**
 * A second version kit, as kit check's rows: its record's metric, then each load's figures as the kit wrote them. A first
 * version kit has its gain alone here (gainRows): the speeds behind it stay in data.loads.
 */
function measureRows(u: UkKit): Row[] {
  if (!isRecordKit(u)) return gainRows(u);
  const figures = u.loads.map((l) => recordFigures(u.metric, l.n, l.stock, l.ours, u.optimized, l.gain));
  return [...metricRows(u.metric), ...figures.map((f, i): Row => [i === 0 ? "kit figures" : "", f])];
}

/** A kit's loads as kit check's row: a first version kit's in requests in flight, a second version kit's in its record's load kind. */
const kitLoads = (u: UkKit): string | null => !isRecordKit(u) ? loadList(u.loads.map(l => l.in_flight))
  : u.loads.length ? `${u.metric.load.kind} ${loadWords(u.loads.map(l => l.n))}` : null;

/** This machine beside what the kit was made for, as kit check's rows. */
function machineRows(k: LocalKit, f: Fits, m: Report): Row[] {
  if (m.os !== "linux") return [["this machine", "cannot run this kit: it is for Linux, with that GPU"]];
  if (!m.gpu) return [["this machine", "no GPU read (check nvidia-smi, amd-smi or rocm-smi)"]];
  const uncertain = uncertainGpu(f, m);
  if (uncertain) return [["this machine", "GPU fit unconfirmed"], ["", uncertain]];
  const memory = k.uk.fit.gpu_memory_gb == null ? "" : `, GPU memory (${k.uk.fit.gpu_memory_gb} GB within 10%)`;
  const by = `compared on GPU ${gpuFit(k.manifest.order, m, k.uk.fit.gpu).by}, GPU count${memory}${m.engine ? " and engine build" : ""}`;
  if (f.gpu === "false" || f.engine === "false") {
    const amount = memory && m.gpu.memory_gb ? `, ${m.gpu.memory_gb} GB` : "";
    const here = `${m.gpu.count}x ${m.gpu.name}${typeOf(m.gpu) !== null ? ` (${typeOf(m.gpu)})` : ""}${amount}, ${m.engine ? `${m.engine.name} ${m.engine.version}` : "engine not read"}`;
    return [["this machine", `differs, ${by}`], ["", `here: ${here}`], ["", "so its numbers here may not match ours"]];
  }
  if (f.engine === "unknown") return [["this machine", "its GPU fits, its engine could not be read"],
    ["", "check in the container or virtual environment that serves the model"]];
  return [["this machine", `fits, ${by}`]];
}

/**
 * Said before an engine upgrade happens (upgrade day): a kit runs on the one engine build it was made for. Where it already
 * ran, its line with --run serves stock on another build of that engine (stepCommand's upgraded). A first start is refused.
 */
const ONE_BUILD = (o: { engine: string; engine_version: string }): string =>
  `It runs only on ${o.engine} ${o.engine_version}. After an upgrade of ${o.engine} the kit is off and kit serve --run starts ${o.engine} without it, at its own speed, so keep that build where it serves.`;

/** The serve row's words in kit check and kit warm: a kit is served only once its verify says verified. */
const SERVE_AFTER = "only after the verify says verified";
/** The same row for a second version kit: its verify result gives no verdict here (readRecordResult), so it is never served from it. */
const NOT_SERVED = "not from this CLI, which gives no verdict on this kit's verify result";
const serveAfter = (u: UkKit): string => isRecordKit(u) ? NOT_SERVED : SERVE_AFTER;

/**
 * `kit check` as a person reads it: the head, the kit's rows, then the next line (null off Linux). What the kit
 * brought stands in its rows (measureRows). `model`: the weights' rows, none where the kit cannot run and nobody named a folder.
 */
function checkLines(kit: LocalKit, bom: KitBom, f: Fits, m: Report, model: Row[], source: Row | null, next: Next | null, install: readonly string[] | undefined, there: There | null): string {
  const u = kit.uk;
  const o = kit.manifest.order;
  const each = (install ?? []).map((l): Row => ["", l]);
  const wrongBuild = m.os === "linux" && f.engine === "false" && f.gpu !== "false" && !uncertainGpu(f, m);
  // Where the kit cannot run, neither its weights nor its own steps matter: one step on the right machine does.
  const here = !there;
  const pairs: Row[] = [
    ["kit", u.optimized ? `makes ${o.engine} faster for this model` : null],
    ["answers", !u.optimized ? null : u.grade === "exact" ? "the same as without the kit, in every test of ours" : "near those without the kit, within the limit of the run"],
    ["kit loads", kitLoads(u)],
    ...measureRows(u),
    ["bill of materials", bom.state === "listed" ? `listed and signed (${bom.files} files)` : bom.state === "unreadable" ? "could not be read, tell RightNow" : null],
    ["made for", `${o.gpu_count}x ${o.gpu_name} (${u.fit.gpu}), ${o.engine} ${o.engine_version}`],
    ["engine build", `only ${o.engine} ${o.engine_version}`],
    // The two ways to serve differ here, and for a service that is slow or down (kit/kube.ts says the same).
    ...(u.optimized && !isRecordKit(u) && here ? [["", `on any other build the kit is off: ${o.engine} starts without it`], ["", "where the kit served before, and nothing starts elsewhere"]] as Row[] : []),
    ...machineRows(kit, f, m),
    ["its engine", wrongBuild && !install ? "No installation source is listed for this build." : null],
    ...(install && here ? [["its engine", `${f.engine === "false" ? "" : "if none is installed here, "}get it with${install.length > 1 ? " one of" : ""}:`] as Row, ...each] : []),
    ...model,
    ...(source && here ? [source] : []),
    // A private kit warms only after its own verify passed on the folder (stepOn), so its row says so.
    ["warm", u.warm && here ? (wrongBuild ? "requires the matching engine" : u.private_model ? "after its verify, once, before traffic" : "once, before traffic") : null],
    ["verify", here ? verifyNeeds(kit, m) : null],
    // Nothing in code stops serving a kit that was not verified, so the person reads it here, wherever a step runs next.
    ["serve", next ? (wrongBuild && !isRecordKit(u) ? "requires the matching engine and a verified kit" : serveAfter(u)) : null],
  ];
  // Another engine build: its line comes first (the rows above hold it), then this check again where that engine runs.
  // Another system or GPU: no step of the kit runs here, so the one step is for the machine with the kit's GPU.
  const nextText = u.needsNewReader ? `${NEW_READER} ${upgradeAdvice(undefined, false)}`
    : next && wrongBuild && !install ? `Use ${o.engine} ${o.engine_version}, then run ${nextLine(next)}`
    : next ? `${install && f.engine === "false" ? "once that engine is here, " : ""}${nextLine(next)}` : "";
  return [
    `${marks().done} Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed, nothing added`,
    ...(u.optimized ? [] : ["  It is a stock kit (no gain was measured, so nothing of ours is in it)."]),
    // A second version kit's verify measures its record's metric, which need not be a speed.
    ...(here ? [`  The verify step checks the weights and measures ${isRecordKit(u) ? "the kit in its own record's metric" : "speed"} on your GPUs.`] : []),
    ...styleRows(pairs),
    ...(there && !u.needsNewReader ? there.lines : [`Next: ${nextText}`]),
  ].join("\n");
}

/** A length in whole minutes, as a person reads it (at least 1). */
/** What a check took. Under a minute the seconds say it: "1 min" for 17 of them is no length that anyone measured. */
const tookWords = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : minutes(s));
const minutes = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;

/**
 * `kit check`: the folder against its signed list, and what the kit is and was made for. Runs nothing. A model folder that
 * lacks files of the kit's own list is refused (kit/weights.ts), since every step after it would measure it for nothing.
 * Where the GPU or the engine is known not to fit, the whole report comes instead, the mismatch first and the files in it as
 * data.model_files: on another GPU no download helps, and on another engine build the engine comes first. `tell` reports
 * them so on any machine: deploy reads the GPU, the engine and a kept verify first.
 */
/** The few names that a file manager leaves are said, never passed over. */
const besideLine = (kit: { beside?: string[] }): string[] => (kit.beside ? [`Also in the folder, and not part of the kit: ${kit.beside.join(", ")}. Nothing loads that, and you can remove it.`] : []);

export type DeploySelection = {
  beforeModel: (signed: Record<string, unknown>) => void;
  online: (lines: () => There) => There;
};
type KitCheckOptions = { model?: string; tell?: boolean; io?: Io;
  /** Update keeps these local file identities through the final switch. */
  compared?: (held: StepKit, folder: string, files: Map<string, string>) => void;
} & Partial<DeploySelection>;

export async function checkKit(dir: string, o: KitCheckOptions = {}, d: KitDeps = {}): Promise<Result> {
  const opened = await openAnyKit(dir, d.keys ?? KIT_KEYS);
  const signed = opened.step ?? opened.kit;
  o.beforeModel?.({ kit_dir: signed.dir, run_id: signed.manifest.run_id, kit_id: signed.manifest.kit_id, order: signed.manifest.order });
  if (opened.step) return programOf(opened.step) ? checkProgram(opened.step, o, d) : checkStepKit(opened.step, o, d);
  const kit = opened.kit;
  const bom = readBom(kit);
  const env = d.env ?? process.env;
  const host = await kitMachine(kit, d);
  const m = kitDevices(host, env);
  const f = fits(kit.manifest.order, m, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  const u = kit.uk, converted_copy = measuredCopy(kit.manifest.converted_copy, u.converted_copy);
  // The model's folder as a step would read it; with none given, the Hugging Face cache's snapshot of the pinned revision.
  // Keep kit check diagnostic for a bad shell setting. Only an omitted setting allows cache discovery.
  const setting = modelInput(undefined, env);
  const fromEnv = setting ? knownModel(undefined, env, null) : null;
  const modelEnv = !setting ? "unset" : fromEnv ? "folder" : "not_a_folder";
  const found = o.model !== undefined ? resolveModel(o.model, env, u.model, !!u.private_model)
    : setting ? fromEnv : knownModel(undefined, env, u.model);
  const source: Row | null = o.model !== undefined ? ["model source", "--model"] : !setting ? null
    : fromEnv ? ["model source", setting.source]
    : [setting.source, "not a folder on this machine, so each step needs --model"];
  const matches = modelMatches(u.model, found?.folder ?? null);
  // A folder this check only found (MODEL, the Hugging Face cache) matters where the kit can run. One given is always read.
  const short = found && (o.model !== undefined || (m.os === "linux" && f.gpu !== "false")) ? modelFilesShort(kit, found.folder) : null;
  if (found && short && o.tell !== true && f.gpu !== "false" && f.engine !== "false") throw modelFilesMissing({ model: u.model, folder: found.folder, files: short, hf: await hfStart(env), data: { kit_dir: kit.dir, run_id: kit.manifest.run_id } });
  // A private kit's folder, read by the same rule: what keeps it from the files the order selected (kit/weights.ts).
  const selection: SelectionProblem | null = u.private_model && found && (o.model !== undefined || (m.os === "linux" && f.gpu !== "false"))
    ? privateFolderProblem(kit, found.folder) : null;
  if (found && selection && o.tell !== true && f.gpu !== "false" && f.engine !== "false") {
    throw selectionDiffers({ run_id: kit.manifest.run_id, kit_dir: kit.dir, folder: found.folder, problem: selection });
  }
  const install = engineLines(kit, f, m);
  // Where the model has to come here first: the line that brings it, as this machine can start it.
  const gets = m.os === "linux" && downloadLine(u.model) !== null && (found === null || matches === "false"), hf = gets ? await hfStart(env) : HF_ELSEWHERE;
  // What to run next, on the machine the kit runs on: its warm step once, else its verify (a private kit's verify comes
  // first, since its warm runs only after its own verify passed on the folder). On another GPU, none: a verify
  // there would never count. A folder of another revision than the kit pins gets no warm or verify either: the line that
  // gets the pinned revision (in the rows), then this check again on its folder. On another engine build, the lines that
  // get the kit's engine, then this check again: `next` holds both only when the lines are signed, since the check alone
  // would only come back here.
  const revision = matches === "false" ? u.model?.revision ?? null : null;
  // A known mismatch still needs a recheck without an installation source.
  // Preserve a recheck for a different model revision, never loop on the same inputs.
  const engineFirst = f.engine === "false" && (install !== null || revision === null);
  // A private kit's folder its selection cannot match is never named in a next step: the step asks for the folder.
  const usable = selection ? undefined : found?.folder;
  const step = u.needsNewReader || m.os !== "linux" || f.gpu === "false" || uncertainGpu(f, m) ? null
    : revision !== null ? nextStep(["kit", "check"], atDir(kit.dir), { model: `<folder of revision ${revision}>` })
    : engineFirst ? nextStep(["kit", "check"], atDir(kit.dir), { model: usable })
    : u.warm && !u.private_model ? warmNext(kit.dir, usable ?? null) : verifyNext(kit.dir, usable ?? null);
  const steps = engineFirst ? installSteps(install) : [];
  // On another system or GPU nothing of the kit runs: one step, on the machine that it is for.
  const there = m.os !== "linux" ? onItsMachine(kit.manifest, kit.dir) : f.gpu === "false" ? onItsMachine(kit.manifest, kit.dir, `a Linux machine with ${kit.manifest.order.gpu_count}x ${kit.manifest.order.gpu_name}`) : null;
  const next = there ? there.next : step === null || (engineFirst && steps.length === 0) ? [] : [...steps, step];
  // A step with a blank to fill in never reaches an agent, so the answer says what is missing.
  const needsModel = step !== null && !runnable(step) && f.engine !== "false";
  return {
    command: "kit check",
    data: {
      ...(there ? { next_step: there.say } : {}),
      ...(needsModel ? { needs: "model", next_step: "Ask the person for the local folder with this model's weights. Then run kit check again with model set to it. Never download weights." } : {}),
      kit_dir: kit.dir,
      ...(converted_copy && { converted_copy }),
      bom,
      run_id: kit.manifest.run_id,
      kit_id: kit.manifest.kit_id,
      files: kit.files,
      bytes: kit.bytes,
      ...(kit.beside ? { beside: kit.beside } : {}),
      order: kit.manifest.order,
      optimized: u.optimized,
      grade: u.grade,
      fit: u.fit,
      // made_for and this_machine say what fit and fits hold, in plain words. fit and fits are the older names of the same values.
      made_for: u.fit,
      this_machine: f,
      model: u.model,
      // A private kit names no model: its selection (the alias it serves as, and the first 12 hex digits of the sha256 of
      // the files the order selected, never the whole digest).
      ...(u.private_model ? { private_model: shownSelection(u.private_model) } : {}),
      model_folder: found?.folder ?? null,
      model_from: found?.from ?? null,
      // The preferred shell setting: unset, a folder here, or not a folder here. Never echo an invalid value.
      model_env: modelEnv,
      model_matches: matches,
      warm: u.warm,
      // A first version kit's unit by its id (tok_s_per_user) or null. A second version kit's metric is its record's,
      // under measure, and metric is null, so a reader that tests metric for today's id never reads it as that. Its loads
      // are values of that record's load kind, so they are named load, never in_flight.
      metric: isRecordKit(u) ? null : u.metric,
      ...(isRecordKit(u) ? { measure: u.metric } : {}),
      loads: isRecordKit(u) ? u.loads.map(({ n, stock, ours, gain }) => ({ load: n, stock, ours, gain })) : u.loads,
      // The loads the kit was priced on (its figures.priced_loads), each of which a verify must measure; null: none named.
      priced_loads: u.priced,
      // How long the kit says that its own test takes: this form of a kit does not say. The limit is where this CLI ends a
      // program that hangs, never a length. verify_log is where the program writes as it runs.
      verify_s: null,
      verify_limit_s: programLimitS(kit, "verify"),
      verify_log: join(kit.dir, ".rightnow-verify.log"),
      // The free GPUs verify needs (the order's GPU count), and the GPUs free on this machine now (null: not read).
      verify_gpus: kit.manifest.order.gpu_count,
      free_gpus: m.free_gpus ?? null,
      // How many GPUs this machine has (null: none read). deploy reads a kit that needs every one of them as a switch.
      machine_gpus: host.gpu?.count ?? null,
      fits: f,
      runs_here: m.os === "linux",
      // File integrity and the local OS are independent of the CLI's ability to read the check.
      ...(u.needsNewReader ? { verify_blocked: "cli_outdated" } : {}),
      // Only when there is something to say: the lines that get the kit's engine, the files the model folder lacks, and
      // the line that gets the revision the kit pins where its weights are not here or are another revision's.
      ...install,
      ...(short ? { model_files: short } : {}),
      // What keeps a private kit's folder from its selection, when it was told and not refused (deploy reads it).
      ...(selection ? { model_selection: selection.reason, model_selection_at: selectionAt(selection) } : {}),
      ...(gets ? { download_line: downloadLine(u.model, hf.start)!, ...(hf.help !== null && { download_help: hf.help }) } : {}),
    },
    // A folder that the person named and that lacks files is said on every machine. A search for weights is not.
    text: [checkLines(kit, bom, f, m, there && !short ? whichModel(u) : u.private_model ? privateModelText(u.private_model, found, selection) : modelText(u.model, found, matches, short, hf), source, step, install?.engine_install, there),
      ...(converted_copy ? [converted_copy.says] : []),
      ...besideLine(kit),
    ].join("\n"),
    ...(next.length ? { next } : {}),
  };
}

/** What this computer is for a step kit. Another card of the same architecture runs the kit's files, and only a check on it says whether it gains there. */
const cardSays = (kit: StepKit, system: boolean, gpu: State, m: Report): string => !system ? `cannot run: this kit runs only on ${systemWords(kit)}` : !m.gpu ? "no GPU read (check nvidia-smi, amd-smi or rocm-smi)"
  : gpu === "true" ? "its GPU fits" : gpu === "false" ? `differs, here: ${m.gpu.count}x ${m.gpu.name}` : "GPU fit unconfirmed";

/** What a check that compiles needs of this computer beside the GPUs. */
const buildSays = (kit: StepKit, os: string): string => needsCompiler(kit) ? `It needs a C compiler that works here, and the header files of its Python. ${getCompiler(systemWord(os), "3").replace(/^On /, "Without them, on ")} ` : "";

/** `kit check` for a kit whose parts go into the person's own program. What this computer is, and what its own check said here, is read here. Every other word of it stands in own/program-kit.ts. */
async function checkProgram(signed: StepKit, o: KitCheckOptions, d: KitDeps): Promise<Result> {
  const program = programOf(signed)!, base = d.env ?? process.env, kit = program.withCopy(signed, base), s = kit.step, order = kit.manifest.order;
  const host = await kitMachine(kit, d), work = verifyWork(kit.manifest.kit_id, base), system = runsOn(kit, host.os, d), last = system ? keptAnswer(kit, base) : null;
  // The GPUs of the check that stands here, as for every kit.
  const prior = last !== null && (passedHere(last.verdict) || notMeasured(kit, last) !== null) ? currentNumbers(host, work, last, base) : null;
  const its = itsGpus(kit, host, base, prior, last && checkedGpus(work, last.quick, !!last.beside, "scope")), env = its?.env ?? base, m = kitDevices(host, env), named = sharedGpuFile() ? null : its;
  const gpu = system ? gpuFit(order, m, s.chip.target, null, false).state : "false", elsewhere = () => itsMachine(kit, system), there = gpu !== "false" ? null : o.online ? o.online(elsewhere) : elsewhere();
  const machine = gpu === "true" && otherCard(kit, m.gpu!.name) ? `${m.gpu!.name}: the same architecture as the kit's GPU. The gain can be another one here` : cardSays(kit, system, gpu, m);
  const fits = await program.programFit(s.model.theirs!, base, o.model, o.io?.signal);
  const changed = !last || last.word === "different_answers" ? null : differentSelection(prior, its, host, env) ? "gpu_changed" : changedHere(kit, work, m);
  const word = last === null ? null : changed ?? last.verdict, passed = !there && passedHere(word), open = changed === null && !there ? notMeasured(kit, last) : null, whole = changed === null && wholeNeeded(last);
  const first = checkTime(s, true), test = s.check.full_s === null ? null : checkTime(s, false), next = there || !m.gpu || test === null ? null : stepVerifyNext(kit, fits.folder, whole);
  const busy = next && !whole && !passed && s.check.chip_alone !== true && inUse(m, order.gpu_count, env, next, false), shared = busy ? roomBeside(kit, m, env)?.fits === true : false, taken = there ? null : takenNow(kit, m, env);
  const step = next === null ? test === null ? NO_ORIGINAL : "No GPU was read on this computer, so the kit's own check can't start here. See that the driver of its GPU answers, then run this again."
    : shared ? sharedLook(next)
    : `Ask the person first: ${whole ? `${last?.fell === "passed_since" ? `${FELL_BEFORE}, so its` : "the kit was refused here, and its"} whole test decides. It` : "the kit's own check"} needs ${minimumGpus(order.gpu_count)} for about ${timeSays(s, whole ? test! : first)}. ${s.check.sounds ? `${SOUNDS_SAYS} ` : ""}${s.check.rows ? `${ROWS_SAYS} ` : ""}${buildSays(kit, m.os)}${taken ? `The GPU cannot hold it now, ${takenWords(taken)}. ` : ""}${program.startIn(kit, base)}`;
  const checked: Here | null = passed ? { answer: last!, now: false, ...(!last!.beside && !logOf(work, last!) && last!.file.started_epoch > 0 && { earlier: whenHere(last!.file.started_epoch * 1000) }) } : null, why = timeWhy(s, test === null ? [first] : [first, test]);
  return program.programCheck(kit, { gpu, machine, there, fits, front: named ? `${named.line} ` : "", check: {
    lines: open !== null ? "now" : program.linesAfter(word), open, next, step,
    rows: [...(named ? [["uses here", named.name], ["", `In front of the line of your own program: ${named.line}`]] as Row[] : []), ...(checked ? [...hereRows(kit, checked), ...settingsRows(kit, checked)] : []),
      ...(test === null ? [["check", NO_ORIGINAL]] as Row[] : [["check", `needs ${order.gpu_count} free GPU${order.gpu_count === 1 ? "" : "s"}, about ${timeWords(first)}`],
        ...(s.check.memory_bytes ? [["", `with ${roomWords(s.check.memory_bytes)} of ${order.gpu_count === 1 ? "its memory" : "the memory of each"} free`]] as Row[] : []), ["", `with --whole about ${timeWords(test)}: then it also says how much faster for certain`], ...(why === null ? [] : [["", why]] as Row[])] as Row[])],
    data: { ...timeData("verify", first), ...(test === null ? { verify_whole_s: null } : timeData("verify_whole", test)), ...(why !== null && { verify_why: why }), verify_gpus: order.gpu_count, checked_here: word, ...(open !== null && { not_measured: open }), ...(whole && test !== null && { whole_needed: true }),
      ...gainsData(kit, checked), ...(named && { uses_gpus: programGpus(named.numbers, named.name, named.line) }), ...(s.check.sounds && { needs_sounds: true }), ...(s.check.rows && { needs_rows: true }), ...(needsCompiler(kit) && { needs_compiler: true }) },
    machine: { ...(shared && { fits_beside: true }), ...(taken && { memory_taken: true, free_bytes_at_most: taken.free, check_needs_bytes: taken.needs, missing_bytes: taken.needs - taken.free }) } } });
}

/**
 * `kit check` for a step kit (kit/step.ts): the folder against its signed list, what it was made for and what the judge
 * measured. Runs nothing. Every word here is this CLI's own, over closed words and numbers of the kit. The runtime is a
 * library of the person's own Python, which only the kit's check can read, so its fit is not known here.
 */
async function checkStepKit(kit: StepKit, o: KitCheckOptions, d: KitDeps): Promise<Result> {
  const host = await kitMachine(kit, d), base = d.env ?? process.env;
  const work = verifyWork(kit.manifest.kit_id, base), system = runsOn(kit, host.os, d);
  const savedAnswer = () => system ? keptAnswer(kit, base) : null;
  const usable = (a: StepAnswer) => passedHere(a.verdict) || notMeasured(kit, a) !== null;
  const choice = (a: StepAnswer | null) => a && usable(a) ? currentNumbers(host, work, a, base) : null;
  // Another matching card may have become free since the check.
  const before = savedAnswer();
  const its = itsGpus(kit, host, base, choice(before), before && checkedGpus(work, before.quick, !!before.beside, "scope"));
  const env = its?.env ?? d.env ?? process.env, order = kit.manifest.order, s = kit.step, takes = requestsForm(kit);
  const prefix = its && !sharedGpuFile() ? its.line + " " : "";
  const m = kitDevices(host, env);
  const converted_copy = measuredCopy(kit.manifest.converted_copy, s.converted_copy);
  const gpu = gpuFit(order, m, s.chip.target, null, false).state;
  const model = namedModel(kit), found = o.model !== undefined ? resolveModel(o.model, env, model, model === null) : knownModel(undefined, env, model);
  const matches = modelMatches(model, found?.folder ?? null);
  // Deploy can use a saved pass without starting a check. That pass names the signed
  // manifest, so compare every file in the selected folder against that same list.
  const compared = new Map<string, string>();
  if (found && system && gpu !== "false" && (o.tell || (s.inputs && before && usable(before)))) {
    if (matches === "false") throw new CliError("model_revision_differs", "That model folder holds another revision than the one the kit pins.", "usage",
      `Nothing was started. ${getModel(kit, await hfStart(env, o.io?.signal))}`);
    const held = await holdModel(kit, found.folder, o.io ?? { json: true, out() {}, err() {} }, false, env, compared);
    o.compared?.(held, found.folder, compared);
  }
  // Names and sizes are read at once: another model's folder is told here, and no line goes on with it. A folder this check only found matters where the kit can run.
  if (found && matches !== "false" && compared.size === 0 && !lacksPlain(kit, found.folder) && o.tell !== true && gpu !== "false" && (o.model !== undefined || system))
    await holdModel(kit, found.folder, o.io ?? { json: true, out() {}, err() {} }, true, env);
  // Reading the weights can take minutes. A new result may have replaced the earlier one by now.
  const last = compared.size ? savedAnswer() : before, prior = choice(last);
  const changed = !last || last.word === "different_answers" ? null : differentSelection(prior, its, host, env) ? "gpu_changed" : changedHere(kit, work, m);
  const here = last === null ? null : changed ?? last.verdict;
  const original = system && gpu !== "false" && existsSync(work) ? originalOnlyHere(kit, env, work, stillHere(kit, work, m), last, lastExamples(kit, work)) : null;
  const notice = original ? `${original} ${RECORDED_CALL}` : "";
  // Its gain stands beside our judge's for as long as that check counts here.
  // A later look replaces the log even if it breaks off without writing an answer. Date the pass that still counts.
  const checked: Here | null = last !== null && passedHere(here) ? { answer: last, now: false,
    ...(!last.beside && !logOf(work, last) && last.file.started_epoch > 0 && { earlier: whenHere(last.file.started_epoch * 1000) }) } : null;
  const whole = changed === null && wholeNeeded(last), first = checkTime(s, true), test = s.check.full_s === null ? null : checkTime(s, false);
  // A kit for the person's own engine: which one their Python has. No check is offered where it could not start.
  const saved = found !== null && lacksPlain(kit, found.folder), folder = found && matches !== "false" && !saved ? found.folder : null;
  const onlySizes = folder !== null && compared.size === 0;
  const e = s.engine, fit = e && await fitOf(e, env), inside = !e || fit!.word === "fits";
  const twice = e && startsTwice(e, { model: folder, second: join(work, SECOND) });
  // A test that broke off in the original's settings ends in the same place again, so it is not offered a second time.
  const open = changed === null && system && gpu !== "false" ? notMeasured(kit, last) : null;
  const verify = open === null && system && m.gpu && gpu !== "false" && inside && s.check.full_s !== null ? [stepVerifyNext(kit, folder, whole)] : [];
  const busy = verify[0] && !whole && !checked && s.check.chip_alone !== true && inUse(m, order.gpu_count, env, verify[0], false);
  const byServer = busy && besideIfRoom(kit, folder, m, env);
  const shared = byServer || (busy && roomBeside(kit, m, env)?.fits && verify[0]);
  if (byServer) verify.unshift(byServer);
  // A model that fills the card, and whether the server may start without the check, by the person's own yes (kit/step-unchecked.ts).
  const fills = verify.length && !shared ? fillsCard(kit, m, whole) : null;
  const byYes = s.serve !== null && system && m.gpu !== null && !whole && (changed !== null || !passedHere(last?.verdict)) && notCompared(kit, last, changed) !== null && noRoom(kit, m, gpu, !differentName(kit, m.gpu.name)) === null;
  const elsewhere = () => itsMachine(kit, system);
  const there = system && gpu !== "false" ? null : o.online ? o.online(elsewhere) : elsewhere();
  // Where a model has to come here first: the line that brings it, as this machine can start it.
  const gets = model !== null && !there && (found === null || matches === "false"), hf = gets || (s.second && !there) ? await hfStart(env) : HF_ELSEWHERE;
  // This command starts nothing, so of a computer that may do it only a check that passed there, on these GPUs and this driver, says yes.
  const runs = there ? false : passedHere(here) ? true : null;
  const holds = system && gpu !== "false" ? takenNow(kit, m, env) : null, taken = byServer ? null : holds;
  // The Python that rightnow connect made, where it has it all and theirs has not: then nothing is to be installed for this kit.
  const made = there ? null : await madePython(kit, env);
  // A kit that the person's own code or engine loads runs on every card of its architecture, and each card has a gain of its own. Said before anything starts.
  const another = s.serve === null && !there && gpu === "true" && otherCard(kit, m.gpu!.name) ? { made_for: order.gpu_name, here: m.gpu!.name, says: `made for ${order.gpu_name}, and this is ${m.gpu!.name}: the gain can be another one here` } : null;
  const pull = s.check.full_s === null && last?.word === "different_answers";
  const step = pull ? PULL_AFTER_MISMATCH
    : verify.length ? `Ask the person first: ${whole ? `${last?.fell === "passed_since" ? `${FELL_BEFORE}, so its` : "the kit was refused here, and its"} whole test decides. It` : "the kit's own check"} needs ${minimumGpus(order.gpu_count)} for about ${timeSays(s, (whole && test) || first)}. ${fills ? `${fills.join(" ")} ` : ""}${s.check.sounds ? `${SOUNDS_SAYS} ` : ""}${s.check.rows ? `${ROWS_SAYS} ` : ""}${buildSays(kit, m.os)}${twice ? `${twice} ` : ""}${taken ? `The GPU cannot hold it now, ${takenWords(taken)}. ` : ""}Start it where python3 has ${neededWords(kit)}.`
    : open !== null ? open
    : e && !inside && system && gpu !== "false" ? engineStep(kit, e, fit!)
    : s.check.full_s === null && system && m.gpu && gpu !== "false" ? noOriginalSays(kit, folder, prefix)
    : there ? there.say : "This machine cannot run the kit. Check it on a machine with the GPUs it was made for.";
  // After a check that stopped for another reason than the kit the longer one is not offered.
  const offered = changed === null && !whole && last?.quick && FELL.includes(last.word) ? null : test, why = timeWhy(s, offered === null ? [first] : [first, offered]);
  const papers = paperData(s.papers), firstSize = papers.sizes?.[0] ?? papers.sizes_not_judged?.[0];
  const inputLines = s.inputs || s.papers.sizes === null ? takesSizes(papers, s.inputs).lines : [];
  const requests = sizeWords(s.papers, s.inputs), label = firstSize && "told_by" in firstSize.says ? "recorded" : "you named";
  const selectionNote = visibleCards(host, env).notice;
  const pairs: Row[] = [
    ["kit", original ? (s.kind === "server" ? "a server for this model" : "a way to compute this model") : s.kind === "server" ? "a faster server for this model" : "a faster way to compute this model"],
    ["made for", `${order.gpu_count}x ${order.gpu_name} (${s.chip.target}), ${order.engine} ${order.engine_version}`],
    ["this machine", system && m.gpu && gpu === "true" && otherCard(kit, m.gpu.name) ? `${m.gpu.name}: the same architecture as the kit's GPU. Only its own check says what it gains here` : cardSays(kit, system, gpu, m)],
    ...(another ? [["card", another.says]] as Row[] : []),
    ...(selectionNote ? [["", selectionNote]] as Row[] : []),
    ...(taken ? [["", takenWords(taken)]] as Row[] : []),
    ["python", `needs ${neededWords(kit)}`],
    ...(needsCompiler(kit) ? [["", "and for its check a C compiler and this Python's header files"]] as Row[] : []),
    ...(made !== null ? madeSays(kit).map((l): Row => ["", l]) : runs === null ? [["", "not looked at here: only the kit's own check says if yours has it"]] as Row[] : []),
    ...(e ? [["engine", fitWords(e, fit!)]] as Row[] : []),
    ...(e?.not_with.length ? [["", `only for a start without ${e.not_with.join(", ")}`]] as Row[] : []),
    ...(e?.adds.length ? [["", `behind your own start line it adds: ${e.adds.map(shellQuote).join(" ")}`]] as Row[] : []),
    // Where the kit cannot run, its weights do not matter: which model it is for does.
    ...(there ? [model === null ? ownModelText(s.model.repo, null)[0]! : ["model", model.repo] as Row]
      : [...(model === null ? ownModelText(s.model.repo, found?.folder ?? null) : modelText(model, found, matches, null, hf, modelLine(s.model, hf.start))), ...(onlySizes ? [["", "its files have the sizes the kit knows. What is in them,"], ["", "only the kit's own check compares"]] as Row[] : []), ...plainText(kit, found?.folder ?? null, saved)]),
    ...(s.second ? [["second model", `a check here also needs ${s.second.repo}, which the original loads where it is at its best`], ["", "get it with this line, then once: kit verify --second FOLDER"], ["", getSecond(s.second, hf.start)], ...(gets ? [] : helpRows(hf))] as Row[] : []),
    ...(its && !sharedGpuFile() ? [["uses here", its.name], ["", `In front of the line of your own program: ${its.line}`]] as Row[] : []),
    ["answers", gradeWords(s.answers.grade)],
    ...(setWords(s.answers) ? [["", setWords(s.answers)]] as Row[] : []),
    ...measuredWords(s.judged).map((l, at): Row => [at > 0 ? "" : noGainThere(s.judged) ? "gain" : "sure gain", l]),
    ["", askedWords(s.judged)],
    ...rivalWords(s.judged).map((l): Row => ["", l]),
    ...foldSays(slowestSays(s)).map((l): Row => ["", l]),
    ...paperWords(s.papers).map((l): Row => ["", l]),
    ["", s.judged.measured === "theirs" ? "by our judge, from what the run measured on a computer of yours. Only a check here says what it is on this one" : "by our judge, on our machine. Only a check on yours says what it is there"],
    ...(shownMachine(s) ? machineText(shownMachine(s)!) : []),
    ...(checked ? hereRows(kit, checked) : []),
    ...settingsRows(kit, checked),
    ...(s.made_from && ownModel(s.model) ? [["also in it", "a small model that was made from a public one, not from yours"]] as Row[] : []),
    ...(s.made_from ? [[ownModel(s.model) ? "" : "made from", `${s.made_from.map(f => `${f.repo} (${f.licence})`).join(", ")}`], ["", "The texts are in the kit, under licence/"]] as Row[] : []),
    pull ? ["verify", "a server comparison cannot clear a wrong answer"] : shared ? ["verify", sharedLook(shared)] : s.check.full_s === null ? ["verify", besideOpen(kit) ? `only beside a server that runs here already, about ${timeWords(first)}` : "not in this version: the kit cannot start the original"] : ["verify", `needs ${order.gpu_count} free GPU${order.gpu_count === 1 ? "" : "s"}, about ${timeWords(first)}${s.check.chip_alone ? ", with no other program on the GPU" : ""}`],
    ...(!byServer && s.check.memory_bytes ? [["", `with ${roomWords(s.check.memory_bytes)} of ${order.gpu_count === 1 ? "its memory" : "the memory of each"} free`]] as Row[] : []),
    ...(fills ?? []).map((l): Row => ["", l]),
    ...(offered === null ? [] : [["", `with --whole about ${timeWords(offered)}: then it also says how much faster for certain`]] as Row[]),
    ...(why === null ? [] : [["", why]] as Row[]),
    ...(s.check.sounds ? [["", "with --sounds DIR: a folder with recordings of your own"], ["", "The kit holds none, and yours stay on this machine"]] as Row[] : []),
    ...(s.check.rows ? [["", "with --requests FILE: your own requests, which it was judged on"], ["", "The kit holds none of them, and the file stays on this machine"]] as Row[] : []),
    ...(typeof takes === "string" ? [] : [["your examples", `with --requests DIR: at least ${fmt(takes.judges)} of your own, beside the original`], ["", takes.parts.map(q => `${KINDS[q.is]} (${q.endings.join(" or ")})${q.needed ? "" : " where there is one"}`).join(", ")], ["", OWN_STAYS]] as Row[]),
    ...(s.needs.length ? [["libraries", `${s.needs.join(", ")} on this machine`]] as Row[] : []),
    ["serve", pull ? "locked on this machine after a wrong answer" : e ? "you start your own engine as ever, with one word of the kit's in front" : s.serve ? byYes && s.check.full_s === null ? "only by your own yes, and kit serve asks for it" : "only after the check here says that the kit is faster and its answers held" : "this kit has no server: your own code loads it"],
    ...(byYes && s.check.full_s !== null ? [["", "or without that check, by your own yes: kit serve asks for it"]] as Row[] : []),
    ...(s.serve ? [["", `asked with POST ${s.serve.path}`]] as Row[] : []),
    ...(s.serve?.numbers ? [["", NUMBERS_ONLY]] as Row[] : []),
    ...(s.serve ? takesWords(s.serve).map((l): Row => ["", l]) : []),
    ...(s.serve?.recipe ? [["", `what stands in a request: ${s.serve.recipe} in the kit`]] as Row[] : []),
    ...(s.serve ? [...longWords(s.serve), ...restartWords(s.serve.restart_s)].map((l): Row => ["", l]) : []),
    ...inputLines.map((l, at): Row => [at === 0 ? "takes" : "", l]),
    ...lengthWords(s.papers, s.inputs ?? []).map((l): Row => ["", l]),
    ...callWords(papers).map((l): Row => ["", l]),
    ...requests.map((l, at): Row => [at === 0 ? label : "", l]),
    ...givesWords(s.papers).map((l): Row => ["gives", l]),
  ];
  const rows = s.papers.sizes === undefined ? styleRows(pairs) : stepRows(pairs, [...inputLines, ...requests]);
  // Whether theirs lacks a package is not looked at, so the install lines are no step of it: they come last, and only as a condition.
  // Where the one that rightnow connect made has them all, there is nothing to install.
  // A kit that passed here and is called from a program has its lines for that program here too, with the Python they are for.
  const install = made !== null ? null : packageLines(kit, env), lines = s.inputs && system && last && (passedHere(here) || open !== null) ? useIn(kit, pythonFor(kit, env), work, last) : null;
  confirmFiles(compared, kit.step.model.theirs);
  return {
    command: "kit check",
    ...(notice && { cardNote: notice }),
    data: {
      kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, files: kit.files, bytes: kit.bytes, ...(kit.beside ? { beside: kit.beside } : {}),
      ...(converted_copy && { converted_copy }),
      order, kind: s.kind, model: model ?? { repo: s.model.repo, revision: null, own: true }, answers: s.answers.grade, ...(s.answers.sets !== undefined && { answer_rows: s.answers.sets }), judged: judgedOf(s.judged, s.kind), ...gainsData(kit, checked), measured_on: shownMachine(s), ...(s.tied && { tied: true }), ...(s.model.read && { plain_line: plainLine(kit, saved ? found!.folder : null) }),
      python: [s.runtime, ...s.runtime.packages].map(p => ({ name: p.name, version: p.version })), libraries: s.needs, inputs: s.inputs, ...papers, ...(install && { install_if_missing: install.lines }), ...(made !== null && madeData(kit, made)), ...(s.made_from && { made_from: s.made_from }),
      model_folder: found?.folder ?? null, model_from: found?.from ?? null, model_matches: matches, ...(folder !== null && { model_compared: onlySizes ? "sizes" : "whole" }), ...(gets && { download_line: modelLine(s.model, hf.start), ...(hf.help !== null && { download_help: hf.help }) }), ...(s.second && { second: { repo: s.second.repo, revision: s.second.revision, ...(!there && Array.isArray(savedSecond(s.second, work)) && { saved: true }) } }),
      ...(its && !sharedGpuFile() && { uses_gpus: programGpus(its.numbers, its.name, its.line) }),
      this_machine: { gpu: system ? gpu : "false", engine: !e ? "unknown" : inside ? "true" : refuses(fit!) ? "false" : "unknown", ...(shared && { fits_beside: true }), ...(holds && { memory_taken: true, free_bytes_at_most: holds.free, check_needs_bytes: holds.needs, missing_bytes: holds.needs - holds.free }) }, runs_here: runs, ...(another && { other_card: another }), ...(e && { engine: { ...e, fit: fit!.word, version_found: fit!.version, says: fitWords(e, fit!), before_yes: twice } }),
      ...timeData("verify", first), ...(test === null ? { verify_whole_s: null } : timeData("verify_whole", test)), ...(why !== null && { verify_why: why }), verify_gpus: order.gpu_count, checked_here: here, ...(open !== null && { not_measured: open }), ...(whole && test !== null && { whole_needed: true }), ...(fills && { fills_card: fills.join(" ") }), ...(byYes && { serve_by_yes: true }), ...(lines && useData(kit.dir, folder ?? MODEL_ASK, lines, callsOf(kit))), ...(!lines && s.inputs && here === null && { after_check: there ? linesThere(kit) : { before_use: BEFORE_USE, use: useLines(kit.dir, folder ?? MODEL_ASK, {}, callsOf(kit)), says: AFTER_CHECK } }), ...(s.check.sounds && { needs_sounds: true }), ...(s.check.rows && { needs_rows: true }), ...(typeof takes !== "string" && { takes_requests: takes }), ...(needsCompiler(kit) && { needs_compiler: true }), serve: s.serve ? { asks: s.serve.asks, path: s.serve.path, ...(s.serve.recipe && { recipe: s.serve.recipe }), host: s.serve.host, ready_s: s.serve.ready_s, ...(s.serve.takes.length > 0 && { takes: s.serve.takes, does_not: NOT_DONE }), ...longData(s.serve), ...(s.serve.restart_s && { first_answer_s: s.serve.restart_s }) } : null,
      next_step: (notice ? `${notice} ` : "") + (another ? `Tell the person first: this kit was ${another.says}. ` : "") + (shared ? sharedLook(shared) + (byServer && verify[1] ? ` The line, with that port in it: ${prefix}${nextLine(byServer)}. Without such a server, the check in next runs once the GPU is free.` : "") : step),
    },
    text: [`${marks().done} Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed, nothing added`, ...besideLine(kit), ...(notice ? [notice] : []), ...(converted_copy ? [converted_copy.says] : []), ...rows, ...(twice && verify.length ? [`Read this before you say yes to its check. ${twice}`] : []), ...(verify[0] ? [verifyLines(verify[0], verify[1], prefix)] : there ? there.lines : open !== null ? open.replaceAll(". ", ".\n").split("\n") : [step]), ...(lines ? useText(kit.dir, folder ?? MODEL_ASK, lines, callsOf(kit), null) : []), ...(made !== null && !lines ? startText(kit, made) : []), ...(install ? [install.maybe, ...install.lines.map(l => `  ${l}`)] : [])].join("\n"),
    ...((next => next.length ? { next } : {})(there ? there.next : verify.length || step !== noOriginalSays(kit, folder, prefix) || !besideOpen(kit) ? verify : [besideNext(kit.dir, folder)])),
  };
}

export const PULL_AFTER_MISMATCH = "This kit gave a wrong answer on this computer, and a comparison with your server cannot clear that. Do not use it here. Write to RightNow from its run page.";
/** A kit that holds no start of the original: its check has nothing to hold the kit to. */
const noOriginal = (kit: StepKit, model: string | null, prefix: string, ask: Record<string, unknown> | null = null): CliError => {
  const rival = kit.step.judged.rival, by = rival ? `RightNow judged it beside ${rival.name} ${rival.version}.` : "RightNow's own figures stand in rightnow kit check.";
  return new CliError("kit_not_ready", besideOpen(kit) ? ALONE : NO_ORIGINAL, "refused", `Nothing was started. ${by}${besideOpen(kit) ? ` ${besideWay(kit, model, prefix)}` : ""}${ask ? `\n${UNCHECKED_HINT}` : ""}`, { retry: false, ...(ask && { data: ask }), ...(besideOpen(kit) && { next: [besideNext(kit.dir, model)] }) });
};
/** Whether this kit has a look beside a server that the person runs already. */
const besideOpen = (kit: StepKit): boolean => BESIDE_LOOK.open && !kit.step.check.rows;
/** Their server runs already, so only the kit's part has to fit beside it. */
function besideIfRoom(kit: StepKit, folder: string | null, m: Report, env: Env, second?: string): Next | null {
  if (!besideOpen(kit) || kit.step.check.sounds) return null;
  const check = checkFile(kit);
  return besideLimit(check) !== null && roomBeside(kit, m, env, besideRoom(check) ?? kit.step.check.memory_bytes)?.fits ? besideNext(kit.dir, folder, { second }) : null;
}
export const verifyLines = (first: Next, ordinary?: Next, prefix = ""): string =>
  `Next: ${prefix}${nextLine(first)}` + (ordinary ? `\nOr, once the GPU is free:\n  ${prefix}${nextLine(ordinary)}` : "");
export const sharedLook = (line: Next): string => line.arguments.beside
  ? "If you serve this model here, leave it running. Use its port. We ask first."
  : "You can check the answers alone while the GPU is in use. We ask first.";
const ALONE = "This kit cannot start the original by itself.", besideWay = (kit: StepKit, model: string | null, prefix: string): string => `Its one look here is beside the server that you run already, while that one runs on: ${prefix}${nextLine(besideNext(kit.dir, model))}`;
const noOriginalSays = (kit: StepKit, model: string | null, prefix: string): string => besideOpen(kit) ? `${ALONE} ${besideWay(kit, model, prefix)}` : NO_ORIGINAL;
/** Whether the GPUs or the driver are other ones than when what stands here was measured. */
const changedHere = (kit: StepKit, work: string, m: Report, on?: string) => changedSince(work, m, on ?? (kit.step.check.full_s === null ? BESIDE_ON : undefined));
/** The same as a yes or a no, for each record in the work folder. */
const stillHere = (kit: StepKit, work: string, m: Report): Holds => on => changedHere(kit, work, m, on) === null;

/** What to do where the engine of this Python is not one that the kernel goes into, or none was found. */
const engineStep = (kit: StepKit, e: StepEngine, f: Fit): string => refuses(f)
  ? `Nothing of the kit goes into this ${e.name}: it would run on without the kernel. Use the kit where ${e.name} is ${e.versions.join(" or ")} as its makers published it.`
  : `Activate the Python that runs your ${e.name}, then run the same line again. For an engine in a container, look inside its image: ${lookInside(kit.dir)}`;

/** A card of another name than the one the kit was made on. Both take the same compiled files, and each has its own gain. */
const differentName = (kit: StepKit, name: string | null): boolean => name !== null && name.toLowerCase() !== kit.manifest.order.gpu_name.toLowerCase();
// A description cannot establish a different card, or prove the same one for the memory check.
const otherCard = (kit: StepKit, name: string | null): boolean => !describedCard(kit.manifest.order.gpu_name) && differentName(kit, name);

/** Whether these are the cards that this command looked at first: it said what it knows of a kit about those. */
const sameGpus = (a: Report, b: Report): boolean => { const of = ({ gpu: g }: Report) => JSON.stringify(g && [g.vendor, g.name, g.count, g.memory_gb, g.driver, !!g.mixed]); return of(a) === of(b); };

/** The newest reading. Where the tool leaves out this time what a compiler builds for on the very same cards, its word of a moment ago stands. */
const withTarget = (m: Report, now: Report): Report =>
  m.gpu && now.gpu && typeOf(m.gpu) !== null && typeOf(now.gpu) === null && sameGpus(m, now) && !selectionChanged(m, now, {}) ? { ...now, gpu: { ...now.gpu, sm: m.gpu.sm, ...(m.gpu.type !== undefined && { type: m.gpu.type }) } } : now;

function stepGpuFit(kit: StepKit, m: Report, step: "verify" | "serve"): State {
  const order = kit.manifest.order, fit = gpuFit(order, m, kit.step.chip.target, null, false).state;
  if (fit === "false") {
    const gpu = `${order.gpu_count}x ${order.gpu_name}`;
    throw new CliError("kit_does_not_fit", `The kit was made for ${gpu}, and this machine's GPU is another one.`, "machine",
      `Nothing was started. ${step === "verify" ? "Check it on" : "Use"} a machine with ${gpu}.`);
  }
  return fit;
}

/** The last check's answer here, or null: one that cannot be read says nothing, and kit verify --last says why. */
function keptAnswer(kit: StepKit, env: Record<string, string | undefined>): StepAnswer | null {
  try { return lastAnswer(kit, env); } catch { return null; }
}

/**
 * A kit for the person's own program whose own check broke off in the original's settings, with no other answer here that
 * speaks for or against it. Nothing was measured, nothing is locked, and the same check ends in the same place, so the
 * person gets the lines to use it, with this in front. It is never a pass. Null for every other kit and end.
 */
function notMeasured(kit: StepKit, a: StepAnswer | null): string | null {
  const s = kit.step;
  if (a?.word !== "settings_failed" || a.fell !== undefined || a.beside || s.inputs === null || s.serve !== null || s.engine) return null;
  return `The kit's own test did not finish on this computer, so nothing was measured here. ${s.judged.measured === "theirs" ? "On the computer of the run" : "On our machine"} the kit and the original were compared already. Compare some answers with your original before you rely on the kit.`;
}

/** Whether the kit's compiled files are for this system and processor, by the names its systems use. */
function runsOn(kit: StepKit, os: string, d: KitDeps): boolean {
  const arch = d.arch ?? process.arch, names = arch === "x64" ? ["x86_64", "amd64"] : arch === "arm64" ? ["aarch64", "arm64"] : [arch];
  return kit.step.systems.some(x => x.os === (os === "win32" ? "windows" : os) && names.includes(x.arch));
}
/** The same by what doctor reads here. */
export const systemRuns = async (kit: StepKit, d: KitDeps): Promise<boolean> => runsOn(kit, (await (d.machine ? d.machine() : doctor())).os, d);
const systemWords = (kit: StepKit): string => [...new Set(kit.step.systems.map(x => `${x.os} (${x.arch})`))].join(" or ") + " with the GPUs";
/** The machine such a kit is for: by its system where this one has another, else by its GPU. */
function itsMachine(kit: StepKit, system: boolean): There {
  const linux = kit.step.systems.some(x => x.os === "linux"), o = kit.manifest.order;
  return onItsMachine(kit.manifest, kit.dir, system ? `a machine with ${o.gpu_count}x ${o.gpu_name}` : linux ? GPU_MACHINE : `a machine with ${systemWords(kit)}`, linux);
}
export type PulledThere = There & { after_check?: { before_use: string; use: string[]; says: string } };
const linesThere = (kit: StepKit) => ({ before_use: BEFORE_USE, use: useLines(KIT_THERE, MODEL_ASK, {}, callsOf(kit)), says: AFTER_CHECK_THERE });
/** The same right after a pull, for a computer whose system the kit does not name. Null where it may run here, and for a kit of the older form. */
export async function pulledElsewhere(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS): Promise<PulledThere | null> {
  const kit = await openStep(dir, keys);
  if (!kit || runsOn(kit, process.platform, {})) return null;
  const there = itsMachine(kit, false);
  return kit.step.inputs ? { ...there, lines: [...there.lines, BEFORE_USE], after_check: linesThere(kit) } : there;
}
/** The same for a kit whose parts go into the person's own program, on every computer. Null for every other kit, and none is opened where that road is closed. */
export async function pulledProgram(dir: string, elsewhere: boolean, keys: Readonly<Record<string, string>> = KIT_KEYS) {
  const kit = programKit() && await openStep(dir, keys), program = kit && programOf(kit);
  if (!kit || !program) return null;
  const there = elsewhere && !runsOn(kit, process.platform, {}) ? itsMachine(kit, false) : null;
  return { there, data: program.pulledData(kit, there), fits: program.pulledFits(kit), lines: program.pulledText(kit, there) };
}
/** The lines alone, for a computer whose system the kit names and that has no GPU of its own: its check says there that it needs one. Only Linux tells that by its device files. */
export async function linesWithoutGpu(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, platform: string = process.platform): Promise<PulledThere["after_check"]> {
  const kit = platform === "linux" ? await openStep(dir, keys) : null;
  return kit?.step.inputs ? linesThere(kit) : undefined;
}
/** The header files of the Python that the check runs in. Its look starts that Python for a moment, and one that gives no answer in that time is not said to lack them. */
const lacksHeaders = (kit: StepKit, env: Record<string, string | undefined>, d: KitDeps): { version: string } | null => {
  const python = needsCompiler(kit) ? pythonOf(env) : null, says = python === null ? null : (d.headers ?? headersHere)(python, env, 5_000);
  return says?.there === false ? says : null;
};
const KIT_WITHOUT = "The kit itself needs neither them nor a compiler.", HEADERS_OF = "A Python from conda, uv or pyenv brings them itself.";
const getHeaders = (system: string, version?: string): string => system === "linux" ? [linuxInstall(false, version ?? "3"), HEADERS_OF].filter(Boolean).join(" ") : "Use a Python installation that includes Python.h.";
function getCompiler(system: string, python?: string): string {
  const step = compilerStep(system);
  if (!python) return step;
  return system === "linux" ? linuxInstall(true, python)! : `${step} ${getHeaders(system)}`;
}
/** What mends one of these two where the kit's own check says it. The kit runs without both, so a person need not think it broken. */
function buildStep(word: string, env: Env | undefined, system: string): string | null {
  if (!UNBUILT.includes(word)) return null;
  if (word === "no_compiler") return `The kit itself needs no compiler. ${compilerStep(system)} Then run the same check again.`;
  const python = env && system === "linux" ? pythonOf(env) : null;
  return `${KIT_WITHOUT} ${getHeaders(system, python === null ? undefined : headersHere(python, env!, 5_000)?.version)} Then run the same check again.`;
}
/** kit_os for such a kit, before anything of it starts. */
function otherSystem(kit: StepKit): CliError {
  const there = itsMachine(kit, false);
  return new CliError("kit_os", `This kit runs only on ${systemWords(kit)}.`, "machine", `Nothing was started. ${there.say}`, { next: there.next });
}

/** The report of a whole test's result, or why none can be made of it. */
const reportFrom = (kit: StepKit, a: StepAnswer, work: string): StepReport => {
  const r = reportOf(kit, a, work);
  if (r === null) throw new CliError("verify_not_run", "This result says nothing that RightNow could judge, so it cannot be sent.", "not_found", "Nothing was sent. It stays on this machine.");
  return r;
};

/**
 * Whether a report that can be sent is kept here. What is kept and makes none is told as such, whatever the words of the command: a first look has no
 * digest, so whoever is told to review one first goes round in a circle. A check that runs now is told by --last.
 */
async function reportKept(kit: StepKit, work: string, env: Env, model: string | undefined, io: Io): Promise<boolean> {
  if (kit.step.check.full_s === null) throw new CliError("verify_not_run", "This kit has no whole test of its own, so no result of it can be sent.", "not_found", "Nothing was sent. A first look is never sent.");
  const last = readDetached(kit, env);
  if ((last && detachedAlive(last)) || verifyRunning(kit, env) || verifyClaimed(kit.manifest.kit_id, env)) return false;
  if (last && !last.requests && !last.look && !wholeKept(work)) throw await noAnswer(kit, work, model, env, true, io);
  const a = wholeAnswer(kit, env), look = lookAnswer(kit, env) ?? besideKept(kit, env), looked = look !== null || lookKept(work);
  if (a !== null) return reportFrom(kit, a, work) !== null;
  const own = !looked && keptOwn(kit, work) !== null;
  const folder = looked || own ? knownModel(model, env, namedModel(kit))?.folder : model;
  const next = stepVerifyNext(kit, folder ?? null, true), ends = endsAlike(look);
  const why = own ? " What your own examples say is never sent." : !looked ? ""
    : ends ? " A first look is never sent, and the whole test would end where that one ended." : " A first look is never sent.";
  throw new CliError("verify_not_run", "No result of the whole test was found here for this kit.", "not_found",
    `Nothing was sent.${why}${ends ? "" : ` With the person's yes, run ${nextLine(next)} on a free GPU.`}`, ends ? {} : { next: [next] });
}

/**
 * `kit verify` for a step kit: its own check on this machine (kit/step-check.ts), or with --last the result it left here.
 * Nothing starts before the kit, the machine, its free GPUs and every file of the model are what the kit names, and
 * nothing is sent. A result that is not `verified` ends with exit 3, as for a kit sold before. Over MCP, and with
 * --detach, it runs in the background (detachStepVerify).
 */
async function verifyStepKit(kit: StepKit, o: KitVerifyOptions, io: Io, d: KitDeps): Promise<Result> {
  const program = programOf(kit);
  if (program) {
    if (o.post || o.retryReport || o.reportSha256 !== undefined || o.reportWorkspace !== undefined) throw usage(program.STAYS_HERE, `Nothing was started or sent. Read its result with ${nextLine(lastVerifyNext(kit.dir, o.model), true)}`);
    kit = program.withCopy(kit, d.env ?? process.env);
    const fits = await program.programFit(kit.step.model.theirs!, d.env ?? process.env, o.model, io.signal, true).catch(e => { checkVerificationActive(io.signal); throw e; });
    // A result that lies here can be read without the copy: nothing starts, and no folder is named with it.
    if (fits.word !== "same" && !(o.last && (fits.word === "unknown" || (fits.word === "another" && o.model === undefined)))) throw program.notChecked(kit.dir, fits);
    o = { ...o, model: fits.folder ?? undefined };
  }
  // Which folder is known here: for a program of theirs it is the copy alone, whatever the shell names for a model.
  const known = (): string | null => program ? o.model ?? null : knownModel(o.model, env, model)?.folder ?? (kept?.state === "there" ? kept.folder : null);
  let kept: CheckedFolder | null = null;
  if ((o.beside !== undefined || o.keyFrom !== undefined || o.yes || o.agreed !== undefined) && (o.last || o.post)) throw usage("--beside starts a look of its own, so it does not go with --last or --post.", "Nothing was started or sent. No figure of such a look is ever sent. Read it with --last alone.");
  // For a kit that was judged on the person's own requests a file with them is a part of its own check. A folder is a comparison of its own, as for every kit.
  const file = kit.step.check.rows && o.requests !== undefined && !(typeof requestsForm(kit) !== "string" && namesFolder(o.requests)), mine = o.requests !== undefined && !file;
  checkInputs(kit, { second: o.second !== undefined, sounds: o.sounds !== undefined, requests: mine, rows: file,
    line: o.line !== undefined, beside: o.beside !== undefined, key: o.keyFrom !== undefined });
  if (o.last && (o.second !== undefined || o.line !== undefined)) throw usage("--last reads a saved result. Leave --second and --line out.");
  if (!mine && (o.table !== undefined || o.tableNames)) throw usage("--table and --table-names go with --requests.", "Nothing was started. Leave them out, or name the folder of your examples too.");
  if (o.tableNames && o.table === undefined) throw usage("--table-names goes with --table.", "Nothing was started. Name the file for the table too.");
  if (o.requests !== undefined && (o.last || o.post)) throw usage("--requests goes with a check that starts, not with --last or --post.", "Nothing was started or sent. Nothing about your examples is ever sent. Read the result with --last alone.");
  if (kit.step.check.rows && o.beside !== undefined) throw noRowsBeside(stepVerifyNext(kit, o.model ?? null));
  if (mine && (o.whole || o.beside !== undefined || o.sounds !== undefined || o.line !== undefined)) throw usage("--requests is a check of its own, so it does not go with --whole, --beside, --sounds or --line.", "Nothing was started. Leave them out.");
  if (o.sounds !== undefined && (o.last || o.post)) throw usage("--sounds goes with a check that starts, not with --last or --post.", "Nothing was started or sent. Leave --sounds out.");
  checkVerificationActive(io.signal);
  // The person's own Python first, and then the one that rightnow connect may have made here. An engine of theirs is theirs alone.
  let env = o.last || kit.step.engine || program ? d.env ?? process.env : o.post ? pythonFor(kit, d.env ?? process.env) : await pythonToStart(kit, d.env ?? process.env, io);
  const work = ensureVerifyWork(kit.manifest.kit_id, env), s = kit.step, order = kit.manifest.order, model = namedModel(kit);
  checkSend(o, o.post === true && !o.retryReport && await reportKept(kit, work, env, o.model, io));
  // Read a past measurement even where it no longer gives permission to use this kit.
  const usableNow = async (a: StepAnswer | null, folder: string | null, instructions = false) => {
    if (!a || (!passedHere(a.verdict) && !(instructions && notMeasured(kit, a))) || (o.model !== undefined && !folder)) return null;
    // The folder of an earlier check was held whole then. Nobody named it now, so a saved result waits for no second reading of it.
    if (folder && folder !== kept?.folder) await holdFor(kit, folder, io, false, env);
    const host = await kitMachine(kit, d).catch(() => null);
    if (!host?.gpu || !runsOn(kit, host.os, d)) return null;
    const prior = currentNumbers(host, work, a, env);
    const its = itsGpus(kit, host, env, prior, checkedGpus(work, a.quick, !!a.beside, "scope"));
    if (differentSelection(prior, its, host, env)) return null;
    const visible = visibleCards(host, its?.env ?? env);
    if (visible.unmapped || visible.order === null) return null;
    const m = kitDevices(host, its?.env ?? env), before = machineAt(work, a.beside ? BESIDE_ON : undefined, a.measured);
    const current = machineOfReport(m), fields = Object.keys(before) as (keyof typeof before)[];
    const fit = gpuFit(order, m, s.chip.target, null, false).state;
    if (fields.some(k => before[k] !== null && current[k] !== null && before[k] !== current[k]) || fit === "false") return null;
    const last = keptAnswer(kit, env);
    if (!last || last.word !== a.word || verifyRunning(kit, env) || verifyClaimed(kit.manifest.kit_id, env)) return null;
    // A missing reading still permits use. It cannot establish a present-day match for the heading.
    const ids = a.measured?.ids, keys = gpuKeys(visible.devices ?? host.gpus ?? []);
    const sameCards = Array.isArray(ids) && keys !== null && ids.length === keys.length &&
      keys.every(key => !key.startsWith("name-") && !key.startsWith("index-") && ids.includes(key));
    return { its, confirmed: fit === "true" && sameCards && fields.every(k => before[k] !== null && current[k] === before[k]) };
  };
  const ownOf = async (r: OwnRun, source: "fresh" | "saved", folder: string | null): Promise<Result> => {
    const check = keptAnswer(kit, env);
    return ownResult(kit, r, { source, work, model: folder, check, checkPassed: !!await usableNow(check, folder), checkNext: stepVerifyNext(kit, folder), took: tookWords });
  };
  const saved = async (): Promise<Result> => {
    const last = readDetached(kit, env);
    if (last && detachedAlive(last)) return runningResult(kit, work, last, o.model, env);
    if (verifyRunning(kit, env) || verifyClaimed(kit.manifest.kit_id, env)) throw checkRuns(kit, o.model);
    // Where nobody names a folder now, the lines of this result name the one of its own check.
    if (!program && !modelInput(o.model, env) && !knownModel(undefined, env, model)) kept = await folderOfCheck(work, folder => holdModel(kit, folder, io, true, env));
    // A look in the background that ended without a word is told as such, and never hidden behind an older answer.
    const wholeOnly = o.whole === true || o.post === true, r = last?.requests || last?.answers ? null : last, own = wholeOnly ? null : keptOwn(kit, work);
    if (last?.requests && !wholeOnly) {
      if (own === null) throw await noAnswer(kit, work, o.model, env, false, io, undefined, true);
      return ownOf(own, "saved", known());
    }
    const alone = wholeOnly ? null : answersKept(kit, env), shownAlone = async () => answersResult(kit, alone!, { source: "saved", next: stepVerifyNext(kit, known()), passed: !!await usableNow(keptAnswer(kit, env), known()), log: null, took: tookWords });
    if (!wholeOnly && (last?.answers || (!last && answersLast(work)))) {
      if (alone === null) throw await noAnswer(kit, work, o.model, env, false, io);
      return shownAlone();
    }
    const theirs = wholeOnly ? null : besideKept(kit, env), a = r?.beside && !wholeOnly ? theirs : r && !r.look && !wholeKept(work) ? null : wholeOnly ? wholeAnswer(kit, env) : r?.look && !lookKept(work) ? null : lastAnswer(kit, env);
    if (a === null && r && !(wholeOnly && r.look)) throw await noAnswer(kit, work, o.model, env, !r.look, io, r.beside);
    // Nothing starts here, so a folder that is not there is only not named.
    const folder = known(), told = async (one: StepAnswer) => {
      const now = s.engine || program ? env : pythonFor(kit, env), mend = await mendOf(kit, one, now, true), log = STOPPED.includes(one.word) ? logOf(work, one) : null;
      const stands = keptAnswer(kit, env), current = await usableNow(stands, folder, true);
      const confirmed = current?.confirmed && stands?.word === one.word && stands.file.started_epoch === one.file.started_epoch && !!stands.beside === !!one.beside;
      return { source: "saved" as const, current: current !== null, confirmed, its: current?.its, system: systemWord(d.platform ?? process.platform), folder, kept: kept !== null, log, tail: log === null || mend ? [] : saidBy(kit, log, env), person: !io.json, work, use: s.inputs && !program ? useIn(kit, pythonFor(kit, env), work, one) : {}, stands, now, mend };
    };
    if ((a === null || (fellBefore(a) && a.fell === "before")) && theirs) return stepResult(kit, theirs, await told(theirs));
    if (a === null && own !== null) return ownOf(own, "saved", folder);
    if (a === null && alone !== null) return shownAlone();
    if (a === null) throw new CliError("verify_not_run", wholeOnly ? "No result of the whole test was found here for this kit." : "No result of a check was found here for this kit.", "not_found",
      `Nothing was sent. With the person's yes, run ${nextLine(stepVerifyNext(kit, folder, wholeOnly))} on a free GPU.`);
    if (o.post) {
      const r = reportFrom(kit, a, work);
      const still = () => { const now = wholeAnswer(kit, env); return now !== null && reportOf(kit, now, work)?.sha256 === r.sha256; };
      const session = await (d.session ?? current)();
      await sendStepReport(kit, r, work, { reviewed: o.reportSha256!, session, still, timeoutMs: d.postMs ?? VERIFY_POST_MS, ...(o.reportWorkspace && { workspace: o.reportWorkspace }), ...(io.signal && { signal: io.signal }) });
    }
    const said = stepResult(kit, a, { ...await told(a), theirs });
    return own === null ? said : { ...said, data: { ...said.data as object, own_examples: ownData(kit, own) } };
  };
  if (o.last) return withFolder(await saved(), kept);
  const beside = besideOf(o.beside, o.keyFrom, o.whole === true, env), most = beside && besideMost(checkFile(kit));
  if (o.yes && !beside) throw usage("--yes goes with --beside.", "Nothing was started. Leave it out.");
  if (o.agreed !== undefined && !beside && (o.whole || mine || o.line !== undefined)) throw usage("--agreed goes with --beside, or with a first look alone.", "Nothing was started. Leave it out.");
  if (o.agreed !== undefined && !CODE.test(o.agreed)) throw usage("--agreed holds what the first call gave.", "Nothing was started. Take data.agreed as it stands.");
  // As for a kit sold before: one tool call cannot wait for a check, and the CLI that this starts never does it again.
  const inBackground = env[DETACHED_ENV] === "1", detach = !inBackground && (o.detach === true || io.waitCapS !== undefined);
  if (detach && (d.platform ?? process.platform) !== "linux") {
    throw new CliError("kit_not_ready", "This kind of kit is checked in the background only on Linux.", "refused",
      `Nothing was started. With the person's yes, run in a terminal: ${nextLine(stepVerifyNext(kit, o.model ?? null, o.whole))}`, { retry: false });
  }
  // Their folder and the table's place are looked at before the machine is: neither needs a GPU.
  const examples = mine ? examplesOf(kit, o.requests!, requestsNext(kit.dir, known())) : null;
  const table = o.table === undefined ? null : tablePlace(o.table, [kit.dir, examples!.folder, verifyRoot(env)]);
  const host = await kitMachine(kit, d), its = itsGpus(kit, host, env, d.stepGpus);
  if (d.stepGpus && !its) throw new CliError("gpu_unread", "The selected GPUs changed during preparation.", "machine", "Nothing was started. Check the GPU selection and try again.");
  const prefix = its && !sharedGpuFile() ? its.line + " " : "";
  env = its?.env ?? gpuEnv(host, env);
  if (its && !io.json) io.err(`The kit is checked on ${its.name}, the kind that it was made for.`);
  tellSelection(host, env, io);
  const m = kitDevices(host, env);
  if (!runsOn(kit, m.os, d)) throw otherSystem(kit);
  stepGpuFit(kit, m, "verify");
  const selected = visibleNumbers(host, env), scope = visibleCards(host, d.env ?? process.env).scope?.map(g => g.index);
  const ids = gpuKeys(visibleCards(host, env).devices ?? host.gpus ?? []) ?? undefined;
  const read = async (): Promise<Report> => {
    const fresh = await gpusAnew(m, d);
    env = gpuEnv(fresh, env);
    if (selectionChanged(host, fresh, env)) throw new CliError("gpu_unread",
      "The selected GPUs changed during preparation.", "machine", "Nothing was started. Check the GPU selection and try again.");
    const now = withTarget(m, kitDevices(fresh, env));
    stepGpuFit(kit, now, "verify");
    return now;
  };
  if (s.check.full_s === null && !beside) {
    if (keptAnswer(kit, env)?.word === "different_answers") throw new CliError("kit_not_ready", PULL_AFTER_MISMATCH, "refused", "Nothing was started.");
    throw noOriginal(kit, known(), prefix);
  }
  // Beside a server of theirs the original is not started, so nothing is built.
  const system = systemWord(m.os), arch = d.arch ?? process.arch;
  const bare = beside || !needsCompiler(kit) ? null : await compilerLacks(env, { system, arch: arch === "x64" ? "x86_64" : arch }, m.gpu?.vendor ?? null, d.compiler);
  const headless = beside ? null : lacksHeaders(kit, env, d);
  if (bare) throw new CliError("start_refused", bare, "machine", `Nothing was started. ${getCompiler(system, headless?.version)} Then run the same check again.`, { data: { reason: "no_compiler" }, retry: false });
  if (headless) throw new CliError("start_refused", "This check compiles the original's best settings, and the Python here lacks its header files (Python.h).", "machine", `Nothing was started. ${KIT_WITHOUT} ${getHeaders(system, headless.version)} Then run the same check again.`, { data: { reason: "no_python_headers" }, retry: false });
  const e = s.engine;
  if (o.line !== undefined && !e) throw usage("--line goes only with a kit that works inside your own engine.", "Nothing was started. Leave it out.");
  if (e) {
    holdPath(e, env);
    const fit = await fitOf(e, env);
    if (fit.word !== "fits") throw new CliError("kit_does_not_fit", refuses(fit) ? `This kit ${fitWords(e, fit)}.` : `This kit's check needs your own engine: ${fitWords(e, fit)}.`, "machine", `Nothing was started. ${engineStep(kit, e, fit)}`, { data: { fit: fit.word, version_found: fit.version } });
  }
  const line = o.line === undefined ? null : readLine(o.line, e!);
  const asks = stepVerifyNext(kit, known(), o.whole), sounds = examples ? null : soundsOf(kit, o.sounds, asks), rows = examples ? null : rowsOf(kit, o.requests, asks);
  const folder = resolveModel(o.model, env, model, model === null).folder;
  // And its Python, before any question: a yes is not used up by it.
  holdPython(kit, env);
  // Its folder is looked at before anything starts. In the background the whole look is the worker's, for a tool call cannot wait for it.
  // Their own server is asked nothing before their yes. A coding agent brings the question to them, and their yes back as the
  // code of that one asking. A bare --yes is a person's, at their own terminal.
  const asked = join(work, BESIDE_ASKED), ask = beside && besideAsk(beside, kit, most!, besideRoom(checkFile(kit)));
  let agreed: string | undefined;
  if (ask !== null) {
    if (d.person || personHere(io, env, d.above)) {
      if (!o.yes) io.err(ask);
      if (!o.yes && !await (d.person?.answers ?? (q => answeredYes(q, io.signal)))("Compare them now? [y/N] ")) throw new CliError("call_cancelled", "Not compared.", "stopped", "Nothing was started, and your server was asked nothing.", { retry: false });
      // The process that measures in the background has no person before it.
      if (detach) agreed = codeOf(askingOf(asked), ask);
    } else if (o.agreed === codeOf(askingOf(asked), ask)) agreed = o.agreed;
    else {
      const code = codeOf(askingOf(asked), ask), again = besideNext(kit.dir, folder, { url: o.beside, key_from: beside!.key_from, second: o.second, detach: o.detach, agreed: code });
      return { command: "kit verify", data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, started: false, ask, agreed: code, beside_server: { port: beside!.port }, next_step: "Show the person data.ask word for word and wait. Never answer it for them: no answer is a no. Only with their yes, run data.if_yes as it stands." },
      text: `Nothing was started, and the server was asked nothing. The question for the person:\n${ask}\nOnly after their yes: ${prefix}${nextLine(again)}`, next: [again], ifYes: again };
    }
  }
  // A first look with a known peak can share. Confirm the GPU is still occupied before offering that choice.
  const mayShare = !beside && !examples && !o.whole && line === null && s.check.chip_alone !== true;
  const lookAgain = mayShare && s.check.memory_bytes && inUse(m, order.gpu_count, env, asks, o.allowUnread);
  if (lookAgain) {
    await sleep(d.freesMs ?? (d.machine ? 0 : 1_000), io.signal);
    checkVerificationActive(io.signal);
  }
  const freed = beside ? m : lookAgain ? await read()
    : await onceFree(m, d, { read, need: order.gpu_count, env, io, allowUnread: o.allowUnread, again: stepVerifyNext(kit, folder, o.whole) });
  // Something else uses the GPU, and it may serve people. Where the check fits beside it, the answers can be compared after their yes, and no speed is said.
  let answers = false;
  if (mayShare) {
    const mark = join(work, ANSWERS_ASKED), code = () => codeOf(askingOf(mark), answersKey(kit)), busy = inUse(freed, order.gpu_count, env, asks, o.allowUnread), room = busy || (inBackground && o.agreed !== undefined) ? roomBeside(kit, freed, env) : null;
    const of = room && roomData(room);
    const byServer = busy && !inBackground && !o.agreed && besideIfRoom(kit, folder, freed, env, o.second);
    const first = byServer ? `${sharedLook(byServer)}\n  ${prefix}${nextLine(byServer)}\n${room?.fits ? "Or compare just the answers without asking your server.\n" : ""}` : "";
    if (busy && byServer && !room?.fits) throw new CliError("gpu_busy", "The GPU is in use. Nothing was started.", "machine", (room ? takenRoom(room) + "\n" : "") + first.trimEnd(), { data: { ...busy.data, ...of }, next: [byServer] });
    if (room && !room.fits) throw new CliError("gpu_busy", busy?.message ?? "The kit's check does not fit beside what uses the GPU now.", "machine", `Nothing was started. ${takenRoom(room)} ${ELSEWHERE}`, { data: { ...busy?.data, ...of } });
    if (room?.fits && !(o.agreed !== undefined && o.agreed === code())) {
      const question = answersAsk(kit, room);
      if (d.person || personHere(io, env, d.above)) {
        io.err(first + question);
        if (!await (d.person?.answers ?? (q => answeredYes(q, io.signal)))(ANSWERS_QUESTION)) throw new CliError("call_cancelled", "Not compared.", "stopped", "Nothing was started, and what runs on the GPU was not touched.", { retry: false });
        if (detach) agreed = code();
        answers = true;
      } else if (busy) {
        const yes = stepVerifyNext(kit, folder, false, sounds, rows, code());
        throw new CliError("gpu_busy", busy.message, "machine", first + (io.json ? "Nothing was started. Show the person data.ask word for word and wait. Never answer it for them: no answer is a no. Only with their yes, run error.data.if_yes as it stands."
          : `Nothing was started. The question for the person:\n${question}\nOnly after their yes: ${prefix}${nextLine(yes)}`), { data: { ...busy.data, ...of, ask: question, agreed: code() }, next: [yes], ifYes: yes });
      }
    } else if (room?.fits) { answers = true; agreed = o.agreed; }
    if (answers && !detach) usedUp(mark);
  }
  if (detach) return detachStepVerify(kit, folder, { ...o, agreed, answers, sounds: sounds ?? undefined, requests: rows ?? undefined, ...(examples && { requests: examples.folder, ...(table !== null && { table }) }) }, io, { ...d, env }, read, examples && { files: filesOf(examples), n: examples.examples.length, ...ownTime(kit, examples) });
  // It counts once: whatever comes of this look, the next one is asked again.
  if (ask !== null) usedUp(asked);
  const again = examples ? requestsNext(kit.dir, folder) : beside ? besideNext(kit.dir, folder, { url: o.beside, key_from: beside.key_from }) : stepVerifyNext(kit, folder, o.whole, sounds, rows), look = o.whole !== true;
  gpuGuard(freed, order.gpu_count, env, again, o.allowUnread, beside !== null || answers);
  const compared = new Map<string, string>();
  const held = await holdFor(kit, folder, io, false, env, compared), second = await secondOf(kit, o.second, work, io, env);
  if (!program) keepFolder(work, folder);
  checkVerificationActive(io.signal);
  const asRoot = isRoot() && o.asRoot === true, plain = asRoot ? null : await Plain.of(held, folder, kitPython(kit, env), env, second?.map(f => f.from!), examples ? filesOf(examples) : [...(sounds === null ? [] : soundFiles(sounds)), ...(rows === null ? [] : [rows])], examples ? "requests" : rows !== null ? "rows" : "sounds"), given = line && (plain?.put(OWN_LINE, line.text) ?? join(work, OWN_LINE));
  const measure = async () => {
    const now = await read();
    checkVerificationActive(io.signal);
    gpuGuard(now, order.gpu_count, env, again, o.allowUnread, beside !== null || answers);
    confirmFiles(compared, kit.step.model.theirs);
    // What runs there can have taken more while the files were prepared, and the yes was to a look that fits beside it.
    if (answers) requireAnswerRoom(kit, now, env);
    const on = machineOfReport(now);
    const warning = visibleCards(host, env).useUnread || visibleCards(now, env).useUnread ? "gpu_unread" as const : undefined;
    const still = stillHere(kit, work, now);
    if (!io.json && examples) {
      io.err(`Comparing the kit with the original on your own ${fmt(examples.examples.length)} example${examples.examples.length === 1 ? "" : "s"}. About ${timeSays(s, ownTime(kit, examples).about)}. ${OWN_STAYS}`);
      if (examples.examples.length < examples.form.judges) io.err(`The kit's rule needs at least ${fmt(examples.form.judges)}, so these can show a fault and no pass.`);
    } else if (!io.json && answers) io.err(answersStart(kit));
    else if (!io.json) io.err(`${look ? "A first look at the kit" : "Measuring the kit"} beside ${beside ? `your server on port ${beside.port}` : s.judged.beside === "library" ? "the original" : "a tuned engine"} on this machine. About ${timeSays(s, beside ? checkTime(s, look) : timeHere(kit, look, env, still))}. Nothing is sent.`);
    if (e && !io.json) io.err(line === null ? startsTwice(e, { model: folder, second: join(work, SECOND) }) : `Your own ${e.name} is started twice: once as it is, and once with the kernel. By your own line.${line.named.length ? ` Named without a value, so not set here: ${line.named.join(", ")}.` : ""} ${INSIDE_SAYS}`);
    const used = program ? null : ourPython(env);
    if (used !== null) {
      keepPython(kit, env, used);
      if (!io.json) io.err(ownPythonUsed());
    }
    if (given && !plain) writeFileSync(given, line!.text, { mode: 0o600 });
    if (!io.json && (asRoot || plain)) io.err(asRoot ? AS_ROOT_LINE : PLAIN_LINE);
    const how = { io, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, live: d.live, plain, hangup: inBackground ? "ignore" as const : undefined, second, path: e && env.PYTHONPATH }, lineWords = given ? ["--line", given] : [];
    if (examples) return { kind: "own" as const, result: await runOwn(kit, folder, examples, how, { table, names: o.tableNames === true, on, warning }) };
    const more = [...lineWords, ...(sounds === null ? [] : ["--sounds", sounds]), ...(rows === null ? [] : ["--rows", rows])];
    if (answers) return { kind: "answers" as const, result: await runAnswers(kit, folder, { ...how, more }) };
    const ran = await runCheck(kit, folder, { ...how, look, more, compared, holds: still, beside: beside && { port: beside.port, words: besideWords(beside), input: besideInput(beside) },
      // The whole test's answer stays with the machine and the send it belongs to.
      before: (at, kept) => ({
        ...(beside ? keepBeside(at, on, beside.port, asRoot, selected, scope, ids) : keepMachine(at, on, asRoot, kept, onOurs(env), selected, scope, ids)),
        ...(warning && { speed_warning: warning }),
      }) });
    return { kind: "check" as const, ran, used };
  };
  // Remove this check's input before another measurement can start. Formatting its result needs no GPU.
  const measured = await reserveGpus(host, env, () => measure().finally(() => {
    if (given) rmSync(given, { force: true });
  })).finally(() => plain?.end());
  if (measured.kind === "own") {
    const r = measured.result;
    // What a check in the background answers lies in a file: counts alone, and neither a single example nor where the table is.
    return ownOf(inBackground ? { ...r, numbers: undefined, table_at: null } : r, "fresh", folder);
  }
  if (measured.kind === "answers") {
    const r = measured.result;
    return answersResult(kit, r.answers, { source: "fresh", next: stepVerifyNext(kit, folder, false, inBackground ? null : sounds, inBackground ? null : rows), passed: !!await usableNow(keptAnswer(kit, env), folder), log: r.log, took: tookWords });
  }
  const { ran, used } = measured;
  if (used === null && passedHere(ran.answer.verdict)) forgetPython(kit, env);
  const answer = ran.answer;
  const mend = await mendOf(kit, answer, env);
  if (passedHere(answer.verdict) || notMeasured(kit, answer) !== null) confirmFiles(compared, kit.step.model.theirs);
  return stepResult(kit, answer, { source: "fresh", its, system, folder, log: ran.log, tail: mend || beside || !STOPPED.includes(answer.word) ? [] : saidBy(kit, ran.log, env), person: !io.json, work, asRoot, env, use: program ? {} : useIn(kit, env), stands: keptAnswer(kit, env), mend,
    // What a check in the background answers lies in a file, and where the recordings or the requests are is written nowhere.
    sounds: inBackground ? null : sounds, rows: inBackground ? null : rows });
}
/** Every file that the check starts the original from: the model's, or those of the copy of their own program. */
async function holdFor(kit: StepKit, folder: string, io: Io, sizes: boolean, env: Env, compared = new Map<string, string>()): Promise<StepKit> {
  const program = programOf(kit);
  if (!program) return holdModel(kit, folder, io, sizes, env, compared);
  try { return await program.holdProgram(kit, folder, io, sizes, compared); } catch (e) { checkVerificationActive(io.signal); throw e; }
}
/** What the user that runs the kit's check has to be able to open: their folder, and each file in it. */
const filesOf = (x: { folder: string; files: readonly { name: string }[] }): string[] => [x.folder, ...x.files.map(f => join(x.folder, f.name))];
const pythonFor = <E extends Env>(kit: StepKit, env: E, starts = false): E => withOwnPython(env, kit.step.runtime, pythonOf(env), starts);
/** The same for a kit that starts now. */
async function pythonToStart<E extends Env>(kit: StepKit, given: E, io: Io): Promise<E> {
  const env = pythonFor(kit, given, true);
  await holdOutside(env, pythonOf(env), io);
  return env;
}
/** The Python of this surrounding where it is ours, and null where it is theirs. */
const ourPython = (env: Env): string | null => { const found = pythonOf(env); return found !== null && isOwnPython(found, env) ? found : null; };
const onOurs = (env: Env): boolean => ourPython(env) !== null;
/** Which Python the lines for the person's own program are for (UseIn). `work`, `a`: an answer from before. The Python of ours that it ran in can have been taken away since. */
function useIn(kit: StepKit, env: Env, work?: string, a?: StepAnswer): UseIn {
  const python = ourPython(env);
  if (python !== null) keepPython(kit, env, python);
  return python !== null ? { use_python: python } : work !== undefined && a && !a.beside && ranInOurs(work, a.quick) ? { use_needs: neededWords(kit) } : {};
}
/** The person's own start line, for as long as the check runs. */
const OWN_LINE = "step-line.json";

const checkRuns = (kit: StepKit, model: string | undefined): CliError => {
  const last = lastVerifyNext(kit.dir, lineModel(kit, model ?? null) ?? undefined);
  return new CliError("kit_busy", "A check of this kit is running already.", "refused", `Nothing new was started. Read it with: ${nextLine(last, true)}`, { next: [last] });
};

/**
 * A step kit's check in the background, on the road of a kit sold before (detachVerify): the same record, output and
 * claim, and a process that is that check from its start to its result. Asked here first is all that can refuse it, but for
 * the inside of the model's files: to read those can take longer than a tool call may wait.
 */
async function detachStepVerify(kit: StepKit, model: string, o: KitVerifyOptions & { answers?: boolean }, io: Io, d: KitDeps, read: () => Promise<Report>, own: { files: string[]; n: number; about: CheckTime; limitS: number } | null = null): Promise<Result> {
  const env = d.env ?? process.env, id = kit.manifest.kit_id, work = ensureVerifyWork(id, env), named = lineModel(kit, model) ?? undefined, last = lastVerifyNext(kit.dir, named), asRoot = isRoot() && o.asRoot === true, look = o.whole !== true, port = besideOf(o.beside, o.keyFrom, !look, env)?.port;
  const held = await holdFor(kit, model, io, true, env);
  if (o.second === undefined || kit.step.second === null) await secondOf(kit, o.second, work, io, env);
  if (kitPython(kit, env) === null) throw noPython(kit, env);
  // What the kit's own user cannot read here is said now. The check makes that user's folder anew, and takes it away.
  if (!asRoot) (await Plain.of(held, model, kitPython(kit, env), env, [], own ? own.files : [...(o.sounds === undefined ? [] : soundFiles(o.sounds)), ...(o.requests === undefined ? [] : [o.requests])], own ? "requests" : o.requests !== undefined ? "rows" : "sounds"))?.end();
  return claimDetach(id, () => checkRuns(kit, model), async () => {
    const machine = await read();
    checkVerificationActive(io.signal);
    if (liveDetached(id, env) || verifyRunning(kit, env)) throw checkRuns(kit, model);
    gpuGuard(machine, kit.manifest.order.gpu_count, env, own ? requestsNext(kit.dir, model) : nextStep(["kit", "verify"], atDir(kit.dir), { model: named, detach: true, whole: !look || undefined, sounds: o.sounds, requests: o.requests, [AS_ROOT_PARAM.name]: asRoot || undefined }), o.allowUnread, port !== undefined || o.answers === true);
    if (o.answers) requireAnswerRoom(kit, machine, env);
    const release = holdGpus(), out = join(work, DETACH_OUT), limit_s = own?.limitS ?? checkLimitS(kit.step, look), still = stillHere(kit, work, machine), about = own?.about ?? (port !== undefined || o.answers ? checkTime(kit.step, look) : timeHere(kit, look, env, still));
    try {
      if (own) forgetOwn(kit, work, env);
      else if (o.answers) forgetAnswers(kit, work, env);
      else if (port !== undefined) forgetBeside(kit, work, env, still);
      else forgetCheck(kit, work, env, look, still);
      const fd = openSync(out, "w", 0o600), started_ms = Date.now();
      let pid: number | null;
      try {
        pid = await startWorker([...(d.self ?? selfArgv()), "kit", "verify", kit.dir, "--model", model, "--json", ...(look ? [] : ["--whole"]), ...(o.requests === undefined ? [] : ["--requests", o.requests]), ...(own ? [...(o.table === undefined ? [] : ["--table", o.table]), ...(o.tableNames ? ["--table-names"] : [])] : []), ...(o.second === undefined ? [] : ["--second", o.second]), ...(o.sounds === undefined ? [] : ["--sounds", o.sounds]), ...(o.allowUnread ? [ALLOW_UNREAD_FLAG] : []), ...(asRoot ? [`--${AS_ROOT_PARAM.name}`] : []), ...(o.line === undefined ? [] : ["--line", resolve(o.line)]),
          // The name of the variable goes on, and never what it holds: the process that this starts reads it itself.
          ...(port === undefined ? o.answers ? ["--agreed", o.agreed!] : [] : ["--beside", o.beside!, "--agreed", o.agreed!]), ...(o.keyFrom === undefined ? [] : ["--key-from", o.keyFrom])],
          { ...process.env, ...(d.env ?? {}), [DETACHED_ENV]: "1" }, fd);
      } finally { closeSync(fd); }
      if (pid === null) throw workerNotStarted();
      try {
        writeDetached(work, { pid, start: processStart(pid), started_ms, limit_s, post: false, ...(own ? { requests: true as const } : look && { look }), ...(o.answers && { answers: true as const }), ...(port !== undefined && { beside: port }), kit_dir: kit.dir });
      } catch { throw workerUncertain(); }
      return {
        command: "kit verify",
        data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: id, detached: true, ...(own ? { own_examples: own.n } : { quick: look }), state: "running", ...(o.answers && { answers_only: true }), ...(port !== undefined && { beside_server: { port } }), pid, started_utc: new Date(started_ms).toISOString(), ...timeData("verify", about), limit_s, post: false, ...(asRoot && { as_root: true }), ...(!own && { log: checkLog(work) }), out },
        text: `${own ? `The check with your own ${fmt(own.n)} example${own.n === 1 ? "" : "s"}` : o.answers ? "A look at the answers alone, beside what runs on the GPU," : port !== undefined ? `A look beside your server on port ${port}` : look ? "A first look" : "The whole test"} runs in the background (process ${pid}), for about ${timeSays(kit.step, about)}. Nothing is sent. Read it with: ${nextLine(last)}\nTo stop it: kill ${pid}`,
        next: [last],
      };
    } finally { release(); }
  }, env);
}

/** Why a check in the background that ended left no answer: its own error again, or that it died without a word. */
async function noAnswer(kit: StepKit, work: string, model: string | undefined, env: Env, whole: boolean, io: Io, port?: number, own = false): Promise<CliError> {
  sweepPlaces();
  // A log that lies here is this check's own (forgetCheck). As at a server that fell: an agent has its lines in their own field, and a terminal quoted.
  // Of one that somebody stopped it holds no reason, and of one with their own examples nothing of a log is ever said.
  const end = detachedEnd(kit, env), log = checkLog(work), tail = own || port !== undefined || end?.code === "call_cancelled" ? [] : saidBy(kit, log, env), lines = tail.length === 0 ? {} : { log, log_tail: tail };
  if (!io.json) for (const l of quoted(tail)) io.err(l);
  const error = end && endedError(end, join(work, DETACH_OUT), own ? null : log, end.code === "model_revision_differs" ? ` ${programOf(kit)?.COPY_STEP ?? getModel(kit, await hfStart(env))}` : "", lines);
  if (error) return error;
  if (own) return new CliError("verify_not_run", "The last check with your own examples did not finish, so no result of it counts.", "not_found", `Nothing was sent. Run it again on a free GPU: ${nextLine(requestsNext(kit.dir, model ?? null))}`, { next: [requestsNext(kit.dir, model ?? null)], data: { reason: "unfinished" } });
  const next = [port === undefined ? stepVerifyNext(kit, model ?? null, whole) : besideNext(kit.dir, model ?? null, { url: `http://127.0.0.1:${port}` })];
  return new CliError("verify_not_run", "The last check of this kit did not finish, so no result of it counts.", "not_found", port === undefined ? `Nothing was sent. With the person's yes, run ${nextLine(next[0]!)} again on a free GPU.` : `Nothing was sent. To look again, run ${nextLine(next[0]!)} while that server runs. Its first call gives the question for the person.`, { next, data: { reason: "unfinished", ...lines } });
}

/**
 * `kit serve` for a step kit that is a server (kit/step-serve.ts): in the person's own terminal it runs in the foreground
 * until they stop it, and anywhere else it gives the one line that does. It starts where the kit's own check passed on this
 * machine, in a first look or in the whole test, and the GPUs and the driver are still the same. Without that it starts only
 * by the person's own yes, typed at their own terminal, and says each time that nothing was compared here (kit/step-unchecked.ts).
 */
async function serveStepKit(kit: StepKit, o: { model?: string; second?: string; extra?: readonly string[]; io: Io; run?: boolean; asRoot?: boolean; allowUnread?: boolean; agreed?: string }, d: KitDeps): Promise<Result> {
  const asRoot = isRoot() && o.asRoot === true;
  let env = kit.step.serve ? await pythonToStart(kit, d.env ?? process.env, o.io) : d.env ?? process.env;
  const s = kit.step, serve = s.serve, io = o.io, order = kit.manifest.order, model = namedModel(kit);
  if (!serve && !s.engine) throw noServer(kit);
  if (s.engine && (o.run || o.extra?.length)) throw usage("This kit starts nothing. Your own engine does, by your own line.", "Nothing was started. Leave out --run and what stands behind --. This command gives the word that goes in front of your line.");
  if (s.engine && o.agreed !== undefined) throw notForThis();
  const above = d.above ?? agentAbove;
  agreedForm(o.agreed, io.json, () => agentMarks(env) || above());
  if (s.engine && o.second !== undefined) await secondOf(kit, o.second, ensureVerifyWork(kit.manifest.kit_id, env), io, env);
  const start = serve ? startWords(serve, o.extra) : null, port = start?.port ?? 0, here = !io.json && (o.run === true || (d.attached ?? (() => attachedHere(env)))());
  const host = await kitMachine(kit, d);
  if (!runsOn(kit, host.os, d)) throw otherSystem(kit);
  const work = ensureVerifyWork(kit.manifest.kit_id, env), last = lastAnswer(kit, env);
  if (s.check.full_s === null && last?.word === "different_answers") throw new CliError("kit_not_ready", PULL_AFTER_MISMATCH, "refused", "Nothing was started.");
  const prior = last && passedHere(last.verdict) ? currentNumbers(host, work, last, env) : null;
  const its = itsGpus(kit, host, env, prior, last && checkedGpus(work, last.quick, !!last.beside, "scope"));
  env = its?.env ?? gpuEnv(host, env);
  const m = kitDevices(host, env, order.gpu_count), fits = stepGpuFit(kit, m, "serve");
  const gpu = its && !sharedGpuFile() ? programGpus(its.numbers, its.name, its.line) : null;
  const changed = last?.word === "different_answers" ? null : differentSelection(prior, its, host, env) ? "gpu_changed" : changedHere(kit, work, m), whole = changed === null && wholeNeeded(last);
  const needed = !passedHere(last?.verdict) ? "not_verified" : changed, alone = serve !== null && s.check.full_s === null && needed !== null;
  // Only the comparison goes by a yes. The card and its memory are held here, what is free and the files at the start.
  const says = serve && needed && !whole ? notCompared(kit, last, changed) : null, other = otherCard(kit, m.gpu?.name ?? null), full = says === null ? null : noRoom(kit, m, fits, !differentName(kit, m.gpu?.name ?? null));
  if (full && o.agreed !== undefined) throw full;
  const offer = says !== null && full === null && m.gpu ? { says, ask: uncheckedAsk(kit, says, m.gpu, other), gpu: m.gpu } : null;
  const known = alone ? knownModel(o.model, env, model)?.folder ?? null : null;
  const prefix = gpu ? gpu.in_front + " " : "";
  if (alone && (!offer || known === null)) throw noOriginal(kit, known, prefix);
  if (!serve) return giveWord(kit, s.engine!, { needed, gpu, whole: whole ? refusedHere(last) : null, folder: (o.model !== undefined ? resolveModel(o.model, env, model, model === null) : knownModel(undefined, env, model))?.folder ?? null }, env);
  const folder = resolveModel(o.model, env, model, model === null).folder, verify = stepVerifyNext(kit, folder, whole);
  const checkLine = prefix + nextLine(verify);
  const why = whole ? refusedHere(last) : needed && NEEDED[needed], how = whole ? "Its whole test decides, on a free GPU" : "Check it first, on a free GPU";
  let own = offer !== null && o.agreed !== undefined && saidYes(kit, offer.gpu, work, o.agreed) ? { says: offer.says, code: o.agreed } : null;
  const again = (more: { agreed?: string; run?: true } = {}) => nextStep(["kit", "serve"], atDir(kit.dir), { model: folder, second: o.second === undefined ? undefined : resolve(pathArg(o.second)), ...(asRoot && { [AS_ROOT_PARAM.name]: true }), ...more }), lineOf = (more?: { agreed?: string; run?: true }) => `${prefix}${nextLine(again(more), false)}${startTail(start!)}`;
  const ask = offer && !own ? { ask: offer.ask, line: lineOf(), next_step: UNCHECKED_NEXT } : null;
  const line = lineOf(own ? { agreed: own.code } : {}), url = `http://${serve.host}:${port}`, asked = askWords(serve, start!);
  const data = { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, ...(gpu && { uses_gpus: gpu }), port, health_url: `${url}/health`, asks: serve.asks, url: `${url}${serve.path}`, ...askData(serve, start!), address_note: OTHERS_REACH, way_back: BACK.server };
  if (!here) {
    const open = needed !== null && !own;
    if (open && alone) throw noOriginal(kit, folder, prefix, ask);
    return {
      command: "kit serve", data: { ...data, ran: false, line, model_folder: folder, ...(asRoot && { as_root: true }), ...(open && { verify_needed: needed, ...ask }), ...(own && { compared_here: false, says: own.says }) },
      text: open ? [`Nothing ran. ${why} ${how}:`, `  ${checkLine}`, ...(ask ? ["Or without it, by your own yes to this:", ask.ask, "This line asks you for it, in your own terminal:", `  ${ask.line}`] : [])].join("\n")
        : ["Nothing ran. Start it in your own terminal, where it runs until you stop it:", `  ${line}`, ...(own ? [own.says] : []), `It answers on ${url}, about ${minutes(serve.ready_s)} at most after the start.`, BACK.server, ...(asked.length > 0 ? [`An application then asks it at ${url}/v1`, `The model's name there is ${start!.name}`, ...pageWords(start!)] : []), OTHERS_REACH_LINES].join("\n"),
      ...(open ? { next: [verify] } : {}),
    };
  }
  const typed = needed !== null && !own;
  tellSelection(host, env, io);
  if (needed && !own) {
    // Asked here alone: of the person, at their own terminal. No flag stands for that answer, and a code is made only after it.
    if (offer && (d.person || personHere(io, env, above))) {
      io.err([...(alone ? [] : [`${why} ${how}:`, `  ${checkLine}`]), offer.ask].join("\n"));
      const { answer, question } = yesWords();
      if (!await (d.person ? d.person.answers(question) : answeredWith(question, answer, io.signal))) throw new CliError("call_cancelled", "Not started.", "stopped", "Nothing was started.", { retry: false });
      own = { says: offer.says, code: keepYes(kit, offer.gpu, work) };
      io.err(`A service starts it with this line, and says the same each time:\n  ${lineOf({ agreed: own.code, run: true })}`);
    } else if (alone) throw noOriginal(kit, folder, prefix, ask);
    else throw new CliError("start_refused", `${why} So it was not started.`, "refused", `${how}: ${checkLine}${offer ? `\n${UNCHECKED_HINT}` : ""}`, { next: [verify], data: { verify_needed: needed } });
  }
  const room = (now: Report): void => {
    // A screen holds memory of nearly every card at home. Whoever knows that nothing else is on it says so, as for the check.
    gpuGuard(now, order.gpu_count, env, again(own ? { agreed: own.code } : {}), o.allowUnread);
    const tight = noneFree(kit, now, env, own === null);
    if (tight) throw tight;
  };
  // A person thinks as long as they like, and a model's files take minutes. Another program can take the cards in that time.
  const asItIs = async (): Promise<Report> => {
    const fresh = await gpusAnew(m, d);
    env = gpuEnv(fresh, env);
    const now = withTarget(m, kitDevices(fresh, env));
    if (!sameGpus(m, now) || selectionChanged(host, fresh, env)) throw new CliError("start_refused", "This machine shows other GPUs now than when this command began.", "machine", "Nothing was started. Start it again, and it goes by what is there then.");
    stepGpuFit(kit, now, "serve");
    return now;
  };
  room(await onceFree(typed ? await asItIs() : m, d, { read: asItIs, need: order.gpu_count, env, io, allowUnread: o.allowUnread, again: again(own ? { agreed: own.code } : {}) }));
  const held = await heldModel(kit, folder, work, io);
  const second = await secondOf(kit, o.second, work, io, env), plain = asRoot ? null : await Plain.of(held, folder, pythonOf(env), env, second?.map(f => f.from!));
  try {
    // The kit too is what it was when this command read it: its signature, every file, and the very same list.
    if ((await openStep(kit.dir, d.keys ?? KIT_KEYS))?.manifest_sha256 !== kit.manifest_sha256) throw new CliError("start_refused", "Another kit is in this folder now than when this command began.", "refused", "Nothing was started. Start it again, and it reads the kit that is there then.");
    room(await asItIs());
  } catch (e) {
    plain?.end();
    throw e;
  }
  if (asRoot || plain) io.err(asRoot ? AS_ROOT_LINE : PLAIN_LINE);
  const used = ourPython(env);
  if (used !== null) { keepPython(kit, env, used); io.err(ownPythonUsed()); }
  if (own) io.err(own.says);
  io.err(`Starting the kit's server. It answers on ${url} once it is ready. Ctrl-C stops it.\n${BACK.server}`);
  const ran = await serveStep(held, serve, folder, port, { io, env, work, plain, second, more: start!.more, onReady: () => io.err([`${marks().done} Ready. POST ${url}${firstPath(serve)}`, ...(serve.numbers ? [NUMBERS_ONLY] : []), ...asked, OTHERS_REACH_LINES].join("\n")) }).finally(() => plain?.end());
  return { command: "kit serve", data: { ...data, ran: true, ...(own && { compared_here: false, says: own.says }), seconds: ran.seconds, stopped: ran.stopped, log: ran.log, way_back: BACK.ended }, text: `The kit's server was stopped after ${ran.seconds} s. Its log: ${ran.log}\n${BACK.ended}` };
}
/**
 * The kit that `kit manifest` prints for. The server of a step kit answers on its own machine alone, so no pod of ours can
 * serve it yet: the refusal says so, and how the person's other machines reach it all the same.
 */
export async function manifestKit(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS): Promise<LocalKit> {
  const kit = await openStep(dir, keys);
  if (!kit) return openKit(dir, keys);
  if (!kit.step.serve) throw new CliError("kit_not_ready", "This kit has no server, so kit manifest prints nothing for it.", "refused",
    `Nothing was printed or applied. ${kit.step.engine ? "It works inside your own engine: rightnow kit serve gives the word for your start line." : "Your own code loads it: rightnow kit check says how."}`, { retry: false, data: { reason: "no_server", run_id: kit.manifest.run_id } });
  throw new CliError("kit_local_only", "This kit has a server of its own, so kit manifest prints nothing for it.", "refused",
    `Nothing was printed or applied. Start it with rightnow kit serve on the machine with the GPUs. ${OTHERS_REACH}`, { data: { run_id: kit.manifest.run_id } });
}
/**
 * `kit serve` for a kit that works inside the person's own engine: the word for their own start line, and whether the kernel
 * is at work now. It starts and changes nothing. Where their engine is here, the word comes only once the kit's own check
 * passed on it. An engine in a container cannot be looked at from outside, so there the word comes with the look for inside.
 */
async function giveWord(kit: StepKit, e: StepEngine, at: { gpu: ReturnType<typeof programGpus> | null; needed: keyof typeof NEEDED | null; whole: string | null; folder: string | null }, env: Env): Promise<Result> {
  const fit = await fitOf(e, env), data = { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, ran: false, fit: fit.word, version_found: fit.version };
  if (refuses(fit)) throw new CliError("kit_does_not_fit", `This kit ${fitWords(e, fit)}.`, "machine", `No word is given for it. ${engineStep(kit, e, fit)}`, { data: { fit: fit.word, version_found: fit.version } });
  const words = wordsOf(kit.dir, e), notes = wordNotes(words, e, env), now = atWork(kit.dir, e), adds = { adds: e.adds };
  if (fit.word !== "fits") {
    const { shell: _, systemd: __, ...inside } = words;
    return { command: "kit serve", data: { ...data, words: inside, ...adds, notes, ...now, look_inside: lookInside(kit.dir), verify_needed: "not_verified" },
      text: ["Nothing was started or changed.", `Not checked here: ${fitWords(e, fit)}.`, "Look inside the engine's image first. It prints fits, or why not:", `  ${lookInside(kit.dir)}`, "Only where it says fits, this goes to your own start:", ...containerLines(words, e), ...notes].join("\n") };
  }
  if (at.needed) {
    const verify = stepVerifyNext(kit, at.folder, at.whole !== null);
    return { command: "kit serve", data: { ...data, ...(at.gpu && { uses_gpus: at.gpu }), verify_needed: at.needed }, text: [`No word yet. ${at.whole ?? NEEDED[at.needed]} ${at.whole ? "Its whole test decides, on a free GPU" : "Check it first, on a free GPU"}. ${startsTwice(e, { model: at.folder, second: join(ensureVerifyWork(kit.manifest.kit_id, env), SECOND) })}`, `  ${at.gpu ? at.gpu.in_front + " " : ""}${nextLine(verify)}`].join("\n"), next: [verify] };
  }
  return { command: "kit serve", data: { ...data, ...(at.gpu && { uses_gpus: at.gpu }), words, ...adds, notes, ...now, way_back: BACK.engine },
    text: ["Nothing was started or changed. Start your own engine as ever, with one word of the kit's:", ...(at.gpu ? [at.gpu.says] : []), ...wordLines(words, e), ...notes, `Now: ${atWorkWords(now, e.name)}.`, BACK.engine].join("\n") };
}

/** An engine's public image often names no user, so a shell in it is root. A kit needs no right of root (kit/plain.ts). */
const isRoot = (): boolean => typeof process.getuid === "function" && process.getuid() === 0;
const PLAIN_LINE = "This shell is root. The kit runs as an ordinary user of its own, with no way back to root.";
const AS_ROOT_LINE = "The kit runs as root, as --as-root says. It needs no right of root.";
/** Why its whole test decides, where a look passed after a check in which the kit itself did not run to its end. */
const FELL_BEFORE = "a look passed here, but the kit had stopped in an earlier check";
const refusedHere = (last: StepAnswer | null): string => last?.fell === "passed_since" ? `${FELL_BEFORE[0]!.toUpperCase()}${FELL_BEFORE.slice(1)}.` : "This kit's own check refused it on this machine.";
const NEEDED = { not_verified: "This kit's own check has not passed on this machine.", gpu_changed: "The GPUs of this machine changed since the kit's check.", driver_changed: "The GPU driver changed since the kit's check." } as const;

const STEP_SENT: Record<StepAnswer["verdict"], string> = { verified: "verified", faster_here: "a first look", below_our_measure: "not faster than the original", failed: "failed", not_comparable: "not comparable" };
const STEP_HEAD: Record<StepAnswer["verdict"], string> = { verified: "verified on this machine", faster_here: "faster on this machine, by a first look", below_our_measure: "not faster on this machine", failed: "failed on this machine", not_comparable: "not measured on this machine" };
/**
 * One answer, and what may be done with the kit. The second follows what stands here (lastAnswer), which can be the other
 * test: a look that passed lifts no refusal of the whole test, and a look that failed takes its pass away.
 */
function stepResult(kit: StepKit, a: StepAnswer, from: { /** Nobody named the folder now: it is the one of the earlier check. */ kept?: boolean; current?: boolean; confirmed?: boolean; its?: ReturnType<typeof itsGpus>; source: "fresh" | "saved"; system: string; folder: string | null; log: string | null; work: string; asRoot?: boolean; /** The surrounding in which it was measured. */ env?: Env; /** The one of now, for a result that is only read. */ now?: Env; /** The last lines of its log, where it did not run through. The program's own words: they go out under a name that says so, and in a terminal quoted. */ tail?: string[]; person?: boolean; /** Which Python the lines for the person's own program are for. */ use: UseIn; stands: StepAnswer | null; /** What this Python lacks for the kit, where the check ended without a word for it. */ mend: Mend | null; /** The last look beside the person's own server, where another result is told. */ theirs?: StepAnswer | null; /** The folder of recordings and the file of requests that this check was given, for the next line alone. */ sounds?: string | null; rows?: string | null }): Result {
  const by = a.beside ?? null, alone = kit.step.check.full_s === null, program = programOf(kit);
  const report = program ? null : reportOf(kit, a, from.work), sent = sentVerdict(from.work, report);
  // A local read knows the folders and report, not which workspace the person approved.
  const share = report && sent === null && from.folder && !from.kept ? nextStep(["kit", "verify"], atDir(kit.dir), {
    model: from.folder, workspace: "SLUG", "workspace-id": "WORKSPACE_ID", last: true, post: true, "report-sha256": report.sha256,
  }) : null;
  // A look beside the person's own server counts by itself only for a kit that has no other. Else what stands beside the original counts.
  const other = from.stands !== null && ((from.stands.word === "different_answers" && a.word !== from.stands.word) || (fellBefore(from.stands) && !fellBefore(a)) || (by ? !from.stands.beside : from.stands.quick !== a.quick)) ? from.stands : null, name = other?.quick ? "first look" : "whole test";
  // The kit did not run to its end in an earlier check here, and this look or the one before it passed: that lifts nothing alone.
  const since = (other ?? a).fell === "passed_since";
  const s = kit.step, e = s.engine, good = from.current !== false && passedHere((other ?? (by && !alone ? null : a))?.verdict), look = a.verdict === "faster_here", made = kit.manifest.order.gpu_name, on = machineAt(from.work, by ? BESIDE_ON : undefined, a.measured).name;
  const broke = a.word === "candidate_failed" && !since ? brokeWords(kit, by ? "Your server answered" : fellBefore(a) ? "What it was held to ran" : "The original ran") : null;
  const past = from.source === "saved" && passedHere(a.verdict) && (!good || !from.confirmed);
  const locked = other?.word === "different_answers" && passedHere(a.verdict);
  const heading = past ? a.file.started_epoch ? `Saved result from ${new Date(a.file.started_epoch * 1000).toISOString().slice(0, 10)} UTC` : "Saved result (date unknown)"
    : locked ? "still locked after a wrong answer"
    : (by && BESIDE_HEAD[a.verdict]) ?? STEP_HEAD[a.verdict];
  // Where the other test refuses the kit here, this one tells no gain in any form, though it passed (answerFigures).
  const shut = saysNo(other), least = shut ? null : a.gain_at_least;
  const server = by ? `your server on port ${by.port}` : undefined, told: Here | null = least !== null || (look && !shut) ? { answer: a, now: from.source === "fresh", past } : null;
  const unread = a.measured?.speed_warning === "gpu_unread";
  const speed = told && gainSays(s.judged, least ?? a.gain_middle!, least !== null && !unread, server, settingsHere(kit, a))
    + (unread ? ". " + SPEED_WARNING : look ? ", " + NOT_SURE : "");
  const sizes = sizeData(s.papers), fast = good && (s.inputs || s.papers.sizes === null) ? takesSizes(sizes, s.inputs) : null;
  const pairs: Row[] = [
    ["result", locked ? "this check did not clear the earlier wrong answer" : past ? "the answers held in that check" : (by && besideSays(a.word, by.port)) ?? (from.mend?.framework ? "the Python here has another version of the kit's library" : program && a.word === "no_runtime" ? program.LACKS : answerWords(a))],
    ...(a.replayed ? [["", REPLAYED]] as Row[] : []),
    ...(by ? [["beside", `your server on port ${by.port}, ${whenHere(by.started_ms)}`]] as Row[] : []),
    // What holds for sure, what this check found and what settings alone give: each says what it stands beside, so that nobody takes one kit's gain for three results.
    ...(told ? [...sureRows(kit), ...hereRows(kit, told, [...underGain(s.judged), ...partWords(s.judged)]), ...settingsRows(kit, told)] : []),
    ...(!past && otherCard(kit, on) ? [["card", `made on ${made}, and this is ${on}${least !== null || (look && !shut) ? ": the gain here is what this check measured" : ""}`]] as Row[] : []),
    ...(a.asked !== null ? [["answers", `${fmt(a.asked)} requests, ${fmt(a.outside!)} outside the rule. The rule: ${gradeWords(s.answers.grade)}`]] as Row[] : []),
    ...(other ? [[fellBefore(other) ? "before" : name, `${answerWords(other).replace(/\.$/, "")}. That is what counts here`]] as Row[] : []),
    ...(from.theirs && from.theirs !== a ? [["and beside", `your server on port ${from.theirs.beside!.port}, ${whenHere(from.theirs.beside!.started_ms)}: ${besideSays(from.theirs.word, from.theirs.beside!.port) ?? answerWords(from.theirs)}`]] as Row[] : []),
    // Whoever puts the kit into a program has to know at which sizes it is fast at all.
    ...(fast ? fast.lines.map((l, at): Row => [at === 0 ? "fast for" : "", l]) : []),
    ["took", tookWords(a.seconds)],
    ["sent", sent !== null ? `yes, after your approval. RightNow's own verdict: ${STEP_SENT[sent]}` : by ? "nothing: no figure of this look is ever sent" : a.quick ? "nothing: a first look is never sent" : "nothing: this result stays on this machine"],
    ...(from.log !== null && !good && !since ? [["log", from.log]] as Row[] : []),
  ];
  const rows = fast && sizes.sizes_say ? stepRows(pairs, fast.lines) : styleRows(pairs);
  const needs = by && besideNeeds(kit, besideRoom(checkFile(kit)), " on it");
  const open = from.current !== false && other === null && !from.mend ? notMeasured(kit, a) : null;
  // The lines of a kit that goes into their own program: after a pass here, and after a refusal the way back alone.
  const putIn = good || open !== null ? "now" : program?.linesAfter(a.verdict) === "no" ? "no" : null;
  const gpu = (good || open !== null) && from.its && !sharedGpuFile() ? programGpus(from.its.numbers, from.its.name, from.its.line) : null;
  const step = alone && (a.word === "different_answers" || from.stands?.word === "different_answers") ? PULL_AFTER_MISMATCH
    : from.mend ? from.mend.says : open !== null ? open : a.word === "no_runtime" ? withRuntime(kit, from.env) : by && a.word === "no_memory" ? `Start your server with a smaller share of the GPU for this look, or come back when there is more room.${needs === null ? "" : ` ${needs}.`}`
    : by && a.word === "stock_failed" ? `Look at that server first.${from.log === null ? "" : ` The log says which of these it was: ${from.log}.`} Where it asks for a key, name the variable that holds it with --key-from.`
    : a.word === "no_memory" ? `Free the GPU${s.check.memory_bytes ? `: the check needs ${fmt(Math.ceil(s.check.memory_bytes / 1e9))} GB on it` : ""}, then run the same check again. If what uses it serves people, run the check at another time or on another computer with the same GPU.`
    : a.word === "needs_sounds" ? `Give the check a folder of your own recordings.\n${SOUNDS_FORM}\nThen: ${nextLine(stepVerifyNext(kit, from.folder ?? null, !a.quick))}`
    : a.word === "needs_rows" ? `${ROWS_JUDGED}\n${ROWS_FORM}\nThen: ${nextLine(stepVerifyNext(kit, from.folder ?? null, !a.quick))}`
    : a.word === "line_refused" ? "Your engine was not started. Where you gave a line of your own with --line, correct that file: the log says in one word what is wrong with it. Without --line, pull the kit again."
    : a.word === "kernel_silent" ? recordedCall(kit) + (e ? "\nRun the same check without --line to use the settings the kit was judged with. Where the kit answers none there either, leave it out: your engine runs as before without it." : "")
    : by || good ? null : buildStep(a.word, from.env ?? from.now, from.system) ?? (STOPPED.includes(a.word) ? `${a.word === "stock_failed" ? "The original has to run here first. " : ""}${stoppedBy(from.log)}`
    : a.word === "unknown" ? "Update rightnow with the installer, then run the same check again." : null);
  // After a look the whole test is the one step left: for how much for certain, or because few requests did not decide it.
  // Where the other test is what counts, only its refusal leaves a step.
  const wholeNext = by ? (alone || good || step !== null ? null : stepVerifyNext(kit, from.folder ?? null, wholeNeeded(from.stands), from.sounds, from.rows)) : step === null && (since || (other ? !good && !FELL.includes(a.word) : a.quick && !["changed_kit", "open_door", "no_network", "stopped", ...FELL].includes(a.word))) ? stepVerifyNext(kit, from.folder ?? null, true, from.sounds, from.rows) : null;
  const wholeFor = `${minimumGpus(kit.manifest.order.gpu_count)} for about ${timeWords(checkTime(s, false))}`;
  const own = `Whether the kit may be used here, its own ${wholeNeeded(from.stands) ? "whole test" : "look"} beside the original says. It needs ${minimumGpus(kit.manifest.order.gpu_count)} for about ${timeWords(checkTime(s, !wholeNeeded(from.stands)))} to measure speed. You can leave your server running and check at another time or on another computer with the same GPU`;
  const hears = wholeNext === null ? "" : `${s.check.sounds ? ` ${SOUNDS_SAYS}` : ""}${s.check.rows ? ` ${ROWS_SAYS}` : ""}`;
  const after = a.word === "kernel_silent" ? `${answerWords(a)} ${step}` : step ?? (wholeNext === null ? null : by ? `${own}. Ask the person before it.` : since ? `Do not use the kit here yet: ${FELL_BEFORE}. The whole test decides. It needs ${wholeFor}. Ask the person before it.` : other ? `Do not use the kit here: the ${name} refused it. A new whole test decides. It needs ${wholeFor}. Ask the person before it.` : look && good ? `The kit can be used here now. The whole test also says how much faster for certain, and needs ${wholeFor}. Ask the person before it.`
    : `This was a first look. The whole test asks many more requests and decides. It needs ${wholeFor}. Ask the person before it.`);
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, verification_source: from.source, model_folder: from.folder,
      ...(a.replayed && { replayed: true }),
      verdict: a.verdict, reason: a.word, ...(from.tail?.length && { log_tail: from.tail }), verified_here: good && a.verdict === "verified", usable_here: good, ...(fast && s.inputs && { inputs: s.inputs, fast_for: fast.fast_for }), ...((good || open !== null) && sizes), ...(by && { beside_server: { port: by.port, measured_utc: new Date(by.started_ms).toISOString() } }), ...(from.theirs && from.theirs !== a && { beside_look: { ...(from.theirs.measured?.speed_warning === "gpu_unread" && { speed_warning: "gpu_unread" }), port: from.theirs.beside!.port, measured_utc: new Date(from.theirs.beside!.started_ms).toISOString(), verdict: from.theirs.verdict, reason: from.theirs.word, ...answerFigures(from.theirs, other ?? a), load: s.judged.load } }), ...(other && { stands: { test: other.quick ? "look" : "whole", verdict: other.verdict, reason: other.word } }), ...((from.asRoot ?? (by ? machineAsRoot(from.work, BESIDE_ON) : ranAsRoot(from.work, a.quick))) && { as_root: true }), made_on: made, measured_on: on, posted: sent !== null, ...(sent !== null && { server_verdict: sent }), ...(from.env && onOurs(from.env) && { python_from: "rightnow" }), quick: a.quick, seconds: a.seconds,
      here: { beside: by ? "your_server" : s.judged.beside, ...(s.judged.by && { gain_in: GAIN_IN[s.judged.by] }), ...(told && { says: speed }), ...answerFigures(a, other), load: s.judged.load, asked: a.asked, outside: a.outside }, judged: judgedOf(s.judged, s.kind), ...(told && gainsData(kit, told)), ...(from.log !== null && { log: from.log }), ...((after !== null || broke !== null) && { next_step: [broke, after === null ? null : after + hears].filter(w => w !== null).join(" ") }), ...(from.mend && { ...(from.mend.framework && { framework: from.mend.framework }), missing: from.mend.missing, ...(from.mend.imported.length > 0 && { missing_as_imported: from.mend.imported }), ...(from.mend.install.length > 0 && { install: from.mend.install }) }), ...(open !== null && { not_measured: open }), ...(gpu && { uses_gpus: gpu }), ...(program && putIn !== null && program.linesData(kit.dir, putIn)), ...((good || open !== null) && s.inputs && !program && { ...useData(kit.dir, from.folder ?? MODEL_ASK, from.use, callsOf(kit)), ...lengthsData(s.papers) }),
      ...(report && { sha256: report.sha256, body: report.body }),
      ...(share && { share: `Only after the person saw data.body in full and said yes to it, run ${nextLine(nextStep(["whoami"], null), true)}. Require data.kit_key null and the original workspace or stop. Replace SLUG and WORKSPACE_ID with its data.workspace.slug and data.workspace.id. ${nextLine(share, true)}` }) },
    text: [`${!past && (good || (by && !other)) && passedHere(a.verdict) ? marks().done : a.verdict === "failed" ? marks().failed : marks().going} Kit ${kit.manifest.kit_id}: ${heading}`, ...rows, ...(broke !== null ? [broke] : []), ...(step !== null ? [step] : []), ...(from.person && from.tail ? quoted(from.tail) : []), ...(wholeNext !== null && by ? [`${own}: ${gpu ? gpu.in_front + " " : ""}${nextLine(wholeNext)}`] : wholeNext !== null ? [`${since ? `${refusedHere(other ?? a).slice(0, -1)}, so the whole test decides` : other ? `The ${name} refused the kit here. Do not use it. A new whole test decides` : look ? "How much for certain" : "This was a first look. The whole test decides"}, ${wholeFor}: ${gpu ? gpu.in_front + " " : ""}${nextLine(wholeNext)}`] : []), ...(gpu ? [gpu.says] : []), ...(program ? putIn === null ? [] : program.linesText(kit.dir, putIn) : (good || open !== null) && s.inputs ? [...useText(kit.dir, from.folder ?? MODEL_ASK, from.use, callsOf(kit), fast && sizes.sizes_say ? null : sizes), ...everyLength(s.papers.lengths), ...callWords(paperData(s.papers))] : [])].join("\n"),
    // A verified server can be started by the person: next names its preview, which starts nothing.
    ...((next => next.length ? { next } : {})([...(good && (s.serve || e) ? [nextStep(["kit", "serve"], atDir(kit.dir), { model: from.folder ?? MODEL_ASK })] : [])])),
    // The whole test is asked for first (after), so its step waits for the yes.
    ...(wholeNext !== null && { ifYes: wholeNext }),
    ...((good || (by && !other && passedHere(a.verdict))) ? {} : { exit: "refused" as const }),
  };
}
/** The ends of a check whose reason only its log says. */
const STOPPED: readonly string[] = ["check_failed", "settings_failed", "exact_failed", "stock_failed"];
/** What a check's log may say here. A company's own model can stand in it by its files and names, and a check of sounds or of the person's own requests can write where those lie: of these only the path is told. */
const saidBy = (kit: StepKit, log: string, env: Env): string[] => ownModel(kit.step.model) || kit.step.check.sounds || kit.step.check.rows || kit.step.papers.called ? [] : tailOf(log, env);
/** The last lines of a log that a kit's program wrote, as a server's are shown: cleaned, few, and without the name of a home folder. */
function tailOf(log: string, env: Env): string[] {
  const tail = logTail(env);
  try {
    // The program could put a link or a pipe in its place: no link is followed, and a pipe is not waited for and gives nothing.
    const fd = openSync(log, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    // Of a longer log the first line of this part is a piece of one, and a path can be cut in it.
    try { const size = fstatSync(fd).size, bytes = Buffer.alloc(Math.min(size, 65_536)), n = readSync(fd, bytes, 0, bytes.length, size - bytes.length); tail.add(bytes.subarray(size > bytes.length ? bytes.indexOf(10) + 1 : 0, n)); } finally { closeSync(fd); }
  } catch { return []; }
  return tail.lines();
}
/** For a person, set apart from this CLI's own words. */
const quoted = (lines: string[]): string[] => lines.length === 0 ? [] : ["The log's last lines, quoted as the check wrote them:", ...lines.slice(-8).map(l => `  | ${l}`)];
/** A check that did not come to its end is mended first. A longer one ends in the same place. */
const stoppedBy = (log: string | null): string => (log === null ? "Run the same check again: its log then says what stopped it." : "The log says what stopped it. Once that is put right, run the same check again.");
/** The original ran here and the kit did not, so nothing speaks against this machine. */
const brokeWords = (kit: StepKit, ran: string): string => `${ran} on this machine, so this can be a fault of the kit itself. Your model without the kit runs as before. Tell RightNow the run's ID: ${kit.manifest.run_id}.`;
/** Of a look beside the person's own server. */
const BESIDE_HEAD: Partial<Record<StepAnswer["verdict"], string>> = { faster_here: "faster than your server, by a first look", below_our_measure: "not surely faster than your server" };

/** A kit of this form brings no warm step, in no version. What comes next for it is its own check. */
function noWarmStep(kit: StepKit, model: string | null): CliError {
  const next = kit.step.check.full_s === null ? null : stepVerifyNext(kit, model);
  return new CliError("kit_not_ready", "This kit has no warm step: there is nothing to warm before its use.", "refused",
    `Nothing ran. ${next ? `Its own check comes next, on free GPUs and with the person's yes: ${nextLine(next, true)}` : "rightnow kit check says what it is."}`, { retry: false, ...(next && { next: [next] }) });
}

/** `kit warm`: the kit's warm step, once before traffic. A kit with none runs nothing and says to verify it next. */
export async function warmKit(dir: string, o: { model?: string; io: Io; allowUnread?: boolean }, d: KitDeps = {}): Promise<Result> {
  const faster = await openStep(dir, d.keys ?? KIT_KEYS);
  if (faster) throw noWarmStep(faster, o.model ?? null);
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireVerifyReader(kit);
  requireLinux(kit.manifest, d.platform);
  const env = d.env ?? process.env;
  const exact = () => modelFolder(o.model, env, kit.uk.model, !!kit.uk.private_model);
  if (o.io.sessionWarm && (kit.dir !== dir || !o.model || exact() !== o.model)) throw changedWarm();
  const base = { kit_dir: kit.dir, run_id: kit.manifest.run_id };
  if (!kit.uk.warm) {
    const folder = knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder;
    requireRevision(kit, folder);
    const next = [verifyNext(kit.dir, folder ?? null)];
    return {
      command: "kit warm",
      data: { ...base, warmed: false, reason: "no_warm_step", step: null },
      text: ["This kit has no warm step, so nothing ran.", ...styleRows([["serve", serveAfter(kit.uk)]]), `Next: ${nextLine(next[0]!)}`].join("\n"),
      next,
    };
  }
  // A separate status call must describe only the explicitly selected pair.
  // Keep the existing private-kit check under the warm lock as well.
  let confirm: (() => void) | undefined;
  if (o.io.sessionWarm) {
    const print = kitPrint(kit, o.model!);
    confirm = () => {
      if (!print || exact() !== o.model || kitPrint(kit, o.model) !== print) throw changedWarm();
    };
    confirm();
  }
  const r = await stepOn(kit, dir, "warm", { model: o.model, io: o.io, allowUnread: o.allowUnread }, d, confirm).catch((e: unknown): never => {
    // Stopped by the person, as a stopped verify says it (130). Exit 8 would send an agent looking for a fault of the machine.
    if (o.io.entry === "shell" && o.io.signal?.aborted && e instanceof CliError && e.code === "kit_step_stopped") {
      throw new CliError("call_cancelled", "Stopped the warm step before it finished.", "stopped", "The kit is unchanged. Run it again on idle GPUs when nothing will stop it.", { retry: false, data: e.data });
    }
    throw e;
  });
  if (confirm) {
    const current = await openKit(dir, d.keys ?? KIT_KEYS);
    if (verifyOrigin(current) !== verifyOrigin(kit) || r.model !== o.model) throw changedWarm();
    confirm();
  }
  // The kit's program ends well also when it stopped short of the whole cache, and says so in its own line.
  const part = r.run!.log_tail?.some(l => /^nvcache: not warmed to the end\b/.test(l)) === true;
  // A private kit warms only after its own verify passed on the folder (stepOn), so what comes next is its serve.
  const next = [kit.uk.private_model ? serveNext(kit.dir, r.model) : verifyNext(kit.dir, r.model)];
  return {
    command: "kit warm",
    data: { ...base, warmed: true, reason: part ? "not_to_the_end" : null, step: r.run },
    text: [part ? `${marks().done} Warmed in part, in ${r.run!.seconds} s. The kit works all the same, and its next start may take longer.` : `${marks().done} Warmed in ${r.run!.seconds} s.`, ...styleRows([["serve", serveAfter(kit.uk)]]), `Next: ${nextLine(next[0]!)}`].join("\n"),
    next,
  };
}

/** The words of where a detached verify is, as a person reads them. */
const PHASE_WORDS: Record<DetachPhase, string> = {
  checking: "checking the kit folder and the machine",
  warming: "warming the kit before measurement",
  measuring: "measuring",
  finishing: "reading its result",
};

type BackgroundReport =
  | (NonNullable<ReturnType<typeof detachedEnd>> & { post_unconfirmed?: never })
  | { posted: false; post_unconfirmed: true; retry_after_s?: number };

/** A background check that ended in an error, told once more: by its own code and in our words, never in its output's. */
function endedError(end: NonNullable<ReturnType<typeof detachedEnd>>, out: string, log: string | null, more = "", lines: { log?: string; log_tail?: string[] } = {}): CliError | null {
  if (end.ok || !end.code || !isErrorCode(end.code)) return null;
  const e = ERRORS[end.code];
  // Its own read of the GPUs failed after this one's answered: the way on is the same start with the flag.
  const anyway = end.code === "gpu_unread" ? " If no engine serves on these GPUs, start the verify again with --allow-unread-gpus." : "";
  const left = end.still_running ? ` Programs that it started were still running then: ${end.still_running.join(", ")}. Look what each is before you end it.` : "";
  const reason = end.signal ? `The background verification program ended on signal ${end.signal}.`
    : end.code === "call_cancelled" ? "The verify that ran in the background was stopped before it finished." : `The verify that ran in the background ended: ${e.meaning}`;
  return new CliError(end.code, reason, e.exit, `Its output: ${out}.${log === null ? "" : ` Its program's log: ${log}.`}${left}${anyway}${more}`,
    end.signal || end.still_running || lines.log_tail ? { data: { ...(end.signal && { signal: end.signal }), ...(end.still_running && { still_running: end.still_running }), ...lines } } : undefined);
}

/**
 * A detached verify of this kit that ended, for --last: its result was written by it when the kept result is newer than
 * its start. One that ended in an error before it wrote a result is that error again, named by its own code, so --last
 * never shows an older result as its own. An interrupted child may have left no terminal message.
 */
function detachedEnded(kit: LocalKit, localOnly = false): BackgroundReport | "unfinished" | null {
  const work = verifyWork(kit);
  const r = readDetached(kit);
  if (!r || detachedAlive(r)) return null;
  const end = detachedEnd(kit);
  const kept = verifyOutTime(kit);
  const warming = !!r.warm_ref && detachedPhase(kit) === "warming";
  const wroteIt = !warming && kept !== null && r.started_ms > 0 && kept >= r.started_ms && !failedProgram(end) && !verifyUnfinished(kit);
  if (!wroteIt && end && detachedPostUnknown(end, r.post)) {
    throw reportUnavailable(kit.manifest.run_id, end.retry_after_s, localOnly || kept === null);
  }
  if (warming) {
    if (end?.code === "kit_home_invalid") throw changedWarm();
    const code = end && !end.ok && end.code && isErrorCode(end.code) ? end.code : "kit_step_stopped";
    throw new CliError(code, "Warm-up ended before verification could start.", ERRORS[code].exit,
      `Review the warm-up log on this machine: ${join(kit.dir, ".rightnow-warm.log")}`,
      { data: { phase: "warming", ...(end?.signal && { signal: end.signal }) }, retry: false });
  }
  const error = end && !wroteIt ? endedError(end, join(work, DETACH_OUT), join(kit.dir, ".rightnow-verify.log")) : null;
  if (error) throw r.warm_ref && error.code === "kit_home_invalid" ? changedWarm() : error;
  // A child can die before runStep clears the old result or writes VERIFY_ATTEMPT.
  // Without a newer result, neither --last nor deploy can use the previous pass.
  if (!wroteIt) return "unfinished";
  if (detachedPostUnknown(end, r.post)) {
    return { posted: false, ...uncertainPost(end?.retry_after_s) };
  }
  // Posted only when it was started with --post: an output that says more is not believed.
  return end?.ok ? { ...end, posted: r.post && end.posted } : null;
}

/** A launch choice never confirms delivery or authorizes another send. */
export function reportingChoice(post?: boolean): string {
  if (post === true) return "This verification was set to send its report to the run. Delivery is unconfirmed.";
  if (post === false) return "There is no recorded instruction to send this verification report.";
  return "The reporting choice for this verification is unknown.";
}

/** --last while a detached verify of this kit runs: how long it has run, its limit and where it is. */
function runningResult(kit: LocalKit | StepKit, work: string, r: Detached, model: string | undefined, env: Env = process.env): Result {
  const seconds = r.started_ms > 0 ? Math.max(0, Math.round((Date.now() - r.started_ms) / 1000)) : undefined;
  const phase = detachedPhase(kit, env);
  const next = [lastVerifyNext(kit.dir, "step" in kit ? lineModel(kit, model ?? null) ?? undefined : model)];
  // The kit's own length of its test, where it names one. The limit is this CLI's, and no word about how long it takes.
  const time = "step" in kit && !r.requests ? checkTime(kit.step, r.look === true) : null, longer = time !== null && seconds !== undefined && longerThanTold(seconds, time);
  const choice = r.kit_dir === kit.dir && !r.post_unrecorded ? r.post : undefined;
  const late = "step" in kit && r.beside !== undefined && seconds !== undefined ? besideLate(seconds, time!.most_s ?? time!.s, checkLog(work)) : null;
  const elapsed = seconds === undefined ? "" : longer ? `${seconds} s so far, ` : `${seconds} s${time ? ` of about ${timeWords(time, "s")}` : ""}, `;
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, ...("step" in kit && { kit_kind: "step", kit_id: kit.manifest.kit_id }), run_id: kit.manifest.run_id, state: "running", ...(r.beside !== undefined && { beside_server: { port: r.beside } }), ...(r.requests && { own_examples: true }), phase, ...(seconds !== undefined && { seconds }), ...(time && (longer || time.most_s !== undefined) && timeData("verify", time)), ...(longer && { longer_than_usual: true }),
      limit_s: r.limit_s, pid: r.pid, post: choice === true, ...(choice === undefined && { post_unrecorded: true }), ...(late !== null && { next_step: `Say this to the person: ${late}` }),
      ...(!r.requests && { log: "step" in kit ? checkLog(work) : join(kit.dir, phase === "warming" ? ".rightnow-warm.log" : ".rightnow-verify.log") }), out: join(work, DETACH_OUT) },
    text: `${r.requests ? "The check with your own examples" : "The verify"} runs in the background: ${elapsed}${PHASE_WORDS[phase]}. ${longer && late === null ? `${PAST} ` : ""}This is not a failure: it ends by itself. Read it again with: ${nextLine(next[0]!)}\n  ${reportingChoice(choice)}${late === null ? "" : `\n  ${late}`}`,
    next,
  };
}

// Only an explicitly requested public-kit warm-up uses this child option.
// The value is local. It cannot select a folder, enable reporting or permit a private warm-up.
const WARM_ENV = "RIGHTNOW_DEPLOY_WARM";
const changedWarm = () => new CliError("kit_home_invalid", "The kit or model selected for warm-up could not be confirmed.", "refused",
  "Check the original kit and model folders. Do not repeat deploy to check progress.", { retry: false });

export function deployWarmRef(kit: LocalKit, model: string, throughHome: boolean): string {
  if (!kit.uk.warm || kit.uk.private_model) throw changedWarm();
  const home = readHome(dirname(kit.dir), "lookup");
  const name = basename(kit.dir);
  if (throughHome && (home?.run_id !== kit.manifest.run_id || home.current !== name)) throw changedWarm();
  const slot = home?.run_id !== kit.manifest.run_id ? null : home.current === name ? "current" : home.previous === name ? "previous" : null;
  if (slot && home?.unreadable?.includes(slot)) throw changedWarm();
  const selected = slot === "current" ? home?.current_model_ref : slot === "previous" ? home?.previous_model_ref : null;
  const print = kitPrint(kit, model);
  if (!print || (selected && homeModelStatus(kit, model, selected) === "different")) throw changedWarm();
  // An explicitly named copy can move from current to previous. A home must still select that copy.
  return (throughHome ? "home." : "copy.") + createHash("sha256").update(JSON.stringify([
    verifyOrigin(kit), model, print, selected?.selection, selected?.print,
  ])).digest("hex");
}

/** A reviewed update warms a candidate beside the selected kit. Recheck both
 * the exact copy and the original selection before and after the warm step. */
export function updateWarmRef(kit: LocalKit, model: string): string {
  const copy = deployWarmRef(kit, model, false);
  const home = readHome(dirname(kit.dir));
  if (home && home.run_id !== kit.manifest.run_id) throw changedWarm();
  return "update." + createHash("sha256").update(JSON.stringify([copy, home])).digest("hex");
}

const matchingWarm = (kit: LocalKit, model: string, ref: string, by?: "update") =>
  (by === "update" ? updateWarmRef(kit, model) : deployWarmRef(kit, model, ref.startsWith("home."))) === ref;

const workerUncertain = () => new CliError("kit_step_failed", "The background verify may have started.", "machine",
  "Check whether it is running before starting another verify.");
const workerNotStarted = () => new CliError("kit_step_failed", "The verify could not start in the background.", "machine", "Nothing ran. Run the same verify without --detach.");
/** This CLI once more, in a session of its own, with its output in `fd`. Null: the system started nothing. */
async function startWorker(argv: readonly string[], env: Env, fd: number): Promise<number | null> {
  let child: ReturnType<typeof spawn> | undefined, launched = false;
  try {
    const proc = child = spawn(argv[0]!, argv.slice(1), { detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env });
    launched = (proc.pid ?? 0) > 0;
    await new Promise<void>((ok, fail) => {
      proc.once("spawn", () => { launched = true; ok(); });
      proc.once("error", fail);
    });
    if (!proc.pid || proc.pid < 1) throw workerUncertain();
    proc.unref();
    return proc.pid;
  } catch {
    if (!launched && !((child?.pid ?? 0) > 0)) return null;
    child?.unref();
    throw workerUncertain();
  }
}

/**
 * `kit verify --detach`: the same verify, run by this CLI again as its own process in its own session (a hangup does not
 * stop it), its output in the kit's work folder, its record beside the work folder's lock. Returns at once. Linux only.
 * The kit's lock, the work folder's lock, the time limit and --post work as in a verify in this terminal: the process it
 * starts is that verify. Checked here first, so a refusal comes back now and not in the output file.
 */
async function detachVerify(dir: string, o: KitVerifyOptions, d: KitDeps, signal?: AbortSignal): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireVerifyReader(kit);
  if (isRecordKit(kit.uk)) throw RECORD_FOREGROUND();
  requireLinux(kit.manifest, d.platform ?? process.platform, "A verify starts in the background only on Linux, on the machine with the GPUs.");
  const host = await kitMachine(kit, d), env = gpuEnv(host, d.env ?? process.env);
  const machine = kitDevices(host, env);
  checkVerificationActive(signal);
  postMaySend(o.post, machine, d.env ?? process.env);
  const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  requireKitGpu(kit, fit, machine);
  const model = modelFolder(o.model, env, kit.uk.model, !!kit.uk.private_model);
  requireRevision(kit, model);
  await requireModelFiles(kit, model, env, misfit(kit, fit, machine));
  requirePrivateFolder(kit, model);
  const install = engineLines(kit, fit, machine);
  // The work folder as runStep makes it (this user's cache folder from the process's own environment).
  const kitId = kit.manifest.kit_id;
  const root = ensureVerifyWork(kitId);
  const last = lastVerifyNext(kit.dir, model);
  const already = () => new CliError("kit_busy", "A verify of this kit already runs in the background.", "refused", `Nothing new started. Read it with: ${nextLine(last, true)}`, { next: [last] });
  // From its checks until its record is written the start holds the kit's claim: a second start of this kit at the same
  // time (another MCP call, another terminal) is refused, and the first one's record and output stay as they are.
  return claimDetach(kitId, already, async () => {
    checkVerificationActive(signal);
    if (liveDetached(kitId)) throw already();
    // A second terminal can finish another attempt during a slow device read.
    // Recheck the reviewed update under the launch claim, before replacing it.
    o.beforeLaunch?.(kit, model);
    if (o.warmRef !== undefined && (kit.dir !== dir || model !== o.model || (o.by === "update" && o.post) ||
        !matchingWarm(kit, model, o.warmRef, o.by))) throw changedWarm();
    checkNewVerification(kit);
    for (const lock of [join(kit.dir, LOCK), join(root, LOCK)]) {
      if (activeLock(lock)) throw new CliError("kit_busy", "Another step of this kit is running, so the verify did not start.", "refused", "Wait for it to end, then run the same command again.");
    }
    gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "verify"], atDir(kit.dir), { model, post: o.post || undefined, detach: true }), o.allowUnread);
    // A step on the GPUs of this process until its record is written; from then on backgroundGuard reads the record.
    const release = holdGpus();
    try {
      const beforeLaunch = verifyWork(kit);
      const work = measurementWork(kit);
      const prev = readDetached(kit);
      // Write the new log beside the old one. The old status stays readable if the OS refuses spawn.
      const out = join(work, DETACH_OUT);
      const staged = out + ".launch";
      const argv = [...(d.self ?? selfArgv()), "kit", "verify", kit.dir, "--model", model, "--json", ...(o.post ? ["--post"] : []), ...(o.allowUnread ? [ALLOW_UNREAD_FLAG] : [])];
      rmSync(staged, { force: true });
      const fd = openSync(staged, "wx", 0o600);
      let mark: number | undefined;
      let pid: number;
      let launched = false;
      const started_ms = Date.now();
      try {
        if ((prev || hasVerifyOut(kit)) && !verifyUnfinished(kit)) mark = openSync(join(work, VERIFY_ATTEMPT), "wx", 0o600);
        // The child must not mistake an earlier PID for another verify and unlink its own log.
        if (prev) rmSync(join(work, DETACH_RECORD));
        // Never inherit an earlier worker's warm-up request.
        const childEnv: Env = { ...process.env, ...env, [DETACHED_ENV]: "1" };
        if (o.warmRef) childEnv[WARM_ENV] = o.warmRef;
        else delete childEnv[WARM_ENV];
        launched = true; // until the system says that it started nothing
        const started = await startWorker(argv, childEnv, fd);
        if (started === null) {
          launched = false;
          await cancelLaunch(work, mark, prev, root);
          throw workerNotStarted();
        }
        pid = started;
      } finally {
        try { if (mark !== undefined) closeSync(mark); } finally { closeSync(fd); }
        if (!launched) {
          rmSync(staged, { force: true });
          // Only an empty, newly allocated copy folder can be discarded. Keep
          // every pre-existing folder and any attempt the worker reached.
          if (work !== beforeLaunch) {
            try { rmdirSync(work); } catch { /* A non-empty folder keeps its own history. */ }
          }
        }
      }
      const verifyLimit = programLimitS(kit, "verify");
      const limit_s = verifyLimit === null ? null : verifyLimit + (o.warmRef ? programLimitS(kit, "warm") ?? 0 : 0);
      try {
        renameSync(staged, out);
        recordLaunch(root, work, { pid, start: processStart(pid), started_ms, limit_s, post: o.post, kit_dir: kit.dir,
          ...(o.warmRef && { warm_ref: o.warmRef }), ...(o.by ? { by: o.by } : {}) });
      } catch {
        // A missing log or PID record after launch is not proof that nothing ran.
        throw workerUncertain();
      }
      return {
        command: "kit verify",
        data: { kit_dir: kit.dir, run_id: kit.manifest.run_id, detached: true, state: "running", pid, started_utc: new Date(started_ms).toISOString(), limit_s, post: o.post, log: join(kit.dir, ".rightnow-verify.log"), out, ...install },
        text: [`The verify runs in the background (process ${pid}). Read it with: ${nextLine(last)}`, reportingChoice(o.post), ...engineText(kit.manifest.order, fit.engine, install?.engine_install)].join("\n"),
        next: [last],
      };
    } finally {
      release();
    }
  });
}

/** A second version kit's verify is not started in the background: its own road (recordVerify) runs in the foreground only. */
const RECORD_FOREGROUND = () => usage("This kit's verify runs only in the foreground, so nothing was started.",
  "Its result is read in its own measure record and shown on this machine, never sent. Run rightnow kit verify KIT_DIR --model MODEL_DIR without --detach, in a terminal on the Linux machine with the GPUs, on GPUs that are not serving.");

/** Words for why a second version kit's verify result gives no verdict (NOT_JUDGED). */
const NOT_JUDGED_WORDS: Record<NotJudged, string> = {
  numbers_only: "the result holds numbers only, and no check of the outputs is read from it",
  direction_unsaid: "the kit's record does not say which way is better",
};

/**
 * `kit verify` of a second version kit: the kit's verify program on this machine, or its kept result with --last, read in
 * the kit's own record (readRecordResult). It shows each reading in the record's unit, judged per load only where the
 * record says which way is better, and gives no verdict: so it never counts as verified (exit 3), serves nothing and
 * sends nothing. The same checks as any verify come before the program runs.
 */
async function recordVerify(kit: LocalKit & { uk: RecordKit }, o: KitVerifyOptions, io: Io, d: KitDeps): Promise<Result & EngineGuidance> {
  if (o.post || o.reportSha256 !== undefined || o.retryReport) {
    throw usage("This kit's verify result is never sent, so --post was refused and nothing ran.",
      "Its result is read in its own measure record and shown on this machine only. Run the same verify without --post.");
  }
  checkVerificationActive(io.signal);
  let env = d.env ?? process.env;
  let ran: StepRun | null = null;
  let model: string | null = null;
  let install: EngineLines | null = null;
  if (!o.last) {
    requireLinux(kit.manifest, d.platform);
    const host = await kitMachine(kit, d);
    env = gpuEnv(host, env);
    const machine = kitDevices(host, env);
    checkVerificationActive(io.signal);
    const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
    // On another GPU nothing is measured, whatever the model's folder: the numbers could never count here.
    requireKitGpu(kit, fit, machine);
    model = modelFolder(o.model, env, kit.uk.model, !!kit.uk.private_model);
    requireRevision(kit, model);
    await requireModelFiles(kit, model, env, misfit(kit, fit, machine));
    requirePrivateFolder(kit, model);
    install = fit.engine === "false" ? engineLines(kit, fit, machine) : null;
    // verify runs the engine twice on this machine's GPUs: never on one in use.
    const again = nextStep(["kit", "verify"], atDir(kit.dir), { model });
    gpuGuard(machine, kit.manifest.order.gpu_count, env, again, o.allowUnread);
    if (!io.json) for (const line of engineText(kit.manifest.order, fit.engine, install?.engine_install)) io.err(line);
    try {
      ran = await runReserved(kit, "verify", host, d, env, again, o.allowUnread, { io, model, env, live: d.live, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, on: onOf(machine) });
    } catch (e) {
      // Only this foreground measurement maps a terminal stop to exit 130. Nothing is reported for it.
      if (io.entry === "shell" && io.signal?.aborted && e instanceof CliError && e.code === "kit_step_stopped") {
        throw new CliError("call_cancelled", "Stopped verification before it finished.", "stopped",
          "Nothing was sent. The partial result was discarded. Verify again only with permission on idle GPUs.", { retry: false });
      }
      throw e;
    }
  } else {
    checkLaunch(kit, o.model, env);
    if (verifyRunning(kit) || liveDetached(kit.manifest.kit_id)) {
      throw new CliError("kit_busy", "A verify of this kit is still running, so its result is not written yet.", "refused", `Read it again with --last when it ends. Its log: ${join(kit.dir, ".rightnow-verify.log")}`);
    }
    if (!hasVerifyOut(kit)) throw noneKept(kit, o.model, env);
    if (verifyUnfinished(kit)) {
      const next = [verifyNext(kit.dir, retryModel(kit, o.model, env))];
      throw new CliError("verify_not_run", "The last verify of this kit did not finish, so no result of it counts.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} again, on a GPU that is not serving.`, { next, data: { reason: "unfinished" } });
    }
  }
  // Read where its verify wrote it: this process's own cache folder, as every verify's work folder (runStep).
  const r: RecordSnapshot = readRecordResult(kit);
  const { metric } = r;
  const readings = r.readings.map((x) => ({ ...x, with_kit: kit.uk.optimized ? withKit(metric, x.stock, x.ours) : null }));
  const kept = readVerifyModel(kit), folder = model ?? kept?.folder ?? null;
  const rows: Row[] = [
    ...metricRows(metric),
    ...r.readings.map((x, i): Row => [i === 0 ? "readings" : "", recordFigures(metric, x.load, x.stock, x.ours, kit.uk.optimized)]),
    ...(kept?.speed_warning ? [["", SPEED_WARNING]] as Row[] : []),
    ["verdict", `not judged: ${NOT_JUDGED_WORDS[r.not_judged]}`],
    ["sent", "nothing: this result stays on this machine"],
    ["serve", NOT_SERVED],
  ];
  return {
    command: "kit verify",
    data: {
      kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, verification_source: ran === null ? "saved" : "fresh", model_folder: folder,
      // No verdict is taken from this result: verdict stays null, and not_judged says why in a closed word.
      verdict: null, not_judged: r.not_judged, verified_here: false, posted: false,
      measure: metric, readings, ...install, ...(kept?.speed_warning && { speed_warning: kept.speed_warning }),
    },
    text: [`Kit ${kit.manifest.kit_id}: its verify result was read, and it is not judged here.`, ...styleRows(rows)].join("\n"),
    // The numbers were read, so ok stays true; it does not count as verified, so `kit verify && kit serve` serves nothing.
    exit: "refused" as const,
  };
}

type KitVerifyOptions = VerifyOptions & {
  detach?: boolean;
  /** Only a step kit: its programs run as root, because the person said so. */
  asRoot?: boolean;
  /** The folder of the second model that a kit may name (kit/step-second.ts). */
  second?: string;
  /** The person's own folder of recordings, for a kit whose model hears (kit/step-sounds.ts). */
  sounds?: string;
  /** The person's own folder of examples, a new file for a table of them, and their names in it (kit/step-requests.ts). For a kit that was judged on their own requests: the file with those (kit/step-rows.ts). */
  requests?: string;
  table?: string;
  tableNames?: boolean;
  /** Only a step kit: the whole test, and not the first look alone. */
  whole?: boolean;
  /** Only a step kit: a look beside the server that the person runs already (kit/beside.ts), the name of the variable with its key, and their yes to it. */
  beside?: string;
  keyFrom?: string;
  yes?: boolean;
  /** The same yes, as a coding agent brings it: the code of that one asking (core/asking.ts). */
  agreed?: string;
  /** Only a kit for the person's own engine: a file with their own start line, for the check alone. */
  line?: string;
  warmRef?: string;
  by?: "update";
  beforeLaunch?: (kit: LocalKit, model: string) => void;
};

/** `kit verify`: the kit's verify program, or its kept result with --last; posts only with --post. */
export async function verifyKit(dir: string, o: KitVerifyOptions, io: Io, d: KitDeps = {}): Promise<Result & EngineGuidance> {
  const options = { ...o };
  try {
    return await verifyKitOnce(dir, options, io, d);
  } catch (e) {
    // Retrying a busy --post can send a report once the other worker finishes.
    if (options.post && e instanceof CliError && e.code === "kit_busy") {
      throw new CliError(e.code, e.message, e.exit, e.hint, { next: e.next, data: e.data, human: e.human, retry: false });
    }
    throw e;
  }
}

async function verifyKitOnce(dir: string, o: KitVerifyOptions, io: Io, d: KitDeps): Promise<Result & EngineGuidance> {
  if (o.detach && o.last) throw usage("--detach and --last do not go together.", "Start the verify with --detach, then read it with --last.");
  const kind = await openStep(dir, d.keys ?? KIT_KEYS);
  if (kind) return verifyStepKit(kind, o, io, d);
  // What a kit does not take is said of a kit that was read. A folder that is missing, or that holds none, is the first thing wrong.
  if (o.asRoot || o.beside !== undefined || o.keyFrom !== undefined || o.yes || o.agreed !== undefined || o.second !== undefined || o.sounds !== undefined || o.requests !== undefined || o.table !== undefined || o.tableNames || o.line !== undefined) await peekKit(dir, d.keys ?? KIT_KEYS);
  if (o.asRoot) throw onlyNewKits();
  if (o.line !== undefined) throw usage("--line goes only with a kit that works inside your own engine.", "Nothing was started. Leave it out.");
  if (o.beside !== undefined || o.keyFrom !== undefined || o.yes || o.agreed !== undefined) throw usage("This kit has no look beside a server that already runs.", "Nothing was started. Leave --beside out: rightnow kit verify then compares it with the stock engine.");
  if (o.second !== undefined) throw noSecond();
  if (o.sounds !== undefined) throw noSounds();
  if (o.requests !== undefined || o.table !== undefined || o.tableNames) throw usage("This kit's check takes no examples of your own.", "Nothing was started. Leave --requests, --table and --table-names out.");
  checkReportChoice(o);
  // Over MCP a verify starts in the background: one tool call cannot wait for hours. The CLI it starts never detaches again.
  const env = d.env ?? process.env;
  const detach = env[DETACHED_ENV] !== "1" && !o.last && (o.detach === true || io.waitCapS !== undefined);
  if ((o.beforeLaunch || o.warmRef !== undefined) && !detach) {
    throw new CliError("kit_busy", "A reviewed background check cannot start inside another verifier.", "refused",
      "Nothing was switched. Check the original kit and model folders in a new terminal.", { retry: false });
  }
  if (detach) {
    checkVerificationActive(io.signal);
    return detachVerify(dir, o, d, io.signal);
  }
  // --last with no verify kept, none running and none started in the background: said from the signed list and the
  // kit's own manifest.json, before every file of a large kit is hashed. Anything else opens the kit whole.
  if (o.last && !o.post) {
    const peeked = await peekKit(dir, d.keys ?? KIT_KEYS).catch(() => null);
    if (peeked) requireVerifyReader(peeked);
    if (peeked && readDetached(peeked) === null && !liveDetached(peeked.manifest.kit_id) && !verifyRunning(peeked) && !hasVerifyOut(peeked)) throw noneKept(peeked, o.model, env);
  }
  let opened = await openKit(dir, d.keys ?? KIT_KEYS);
  // A second version kit's verify reads its numbers in its own record and gives no verdict: a road of its own.
  if (isRecordKit(opened.uk)) return recordVerify(opened as LocalKit & { uk: RecordKit }, o, io, d);
  const warm = env[DETACHED_ENV] === "1" ? env[WARM_ENV] : undefined;
  if (!o.last && warm !== undefined) {
    if (io.entry === "mcp" || !o.model || dir !== opened.dir) throw changedWarm();
    const model = o.model;
    // The launcher publishes the PID after spawn. An environment value alone
    // must never turn a normal verify into a warm-up.
    for (let n = 0; n < 100 && verifyClaimed(opened.manifest.kit_id); n++) await Bun.sleep(25);
    const confirm = () => {
      const worker = selectedWorker(opened);
      if (!worker || worker.pid !== process.pid || worker.start === null || worker.start !== processStart(process.pid) ||
          worker.warm_ref !== warm || worker.kit_dir !== opened.dir || worker.post_unrecorded || worker.post !== o.post ||
          (worker.by === "update" && worker.post) || worker.consumed_by) throw changedWarm();
      if (!matchingWarm(opened, model, warm, worker.by)) throw changedWarm();
      checkVerificationActive(io.signal);
    };
    confirm();
    checkNewVerification(opened);
    requireVerifyReader(opened);
    requireLinux(opened.manifest, d.platform);
    await stepOn(opened, dir, "warm", { model, io, allowUnread: o.allowUnread }, d, confirm);
    event(io, { event: "finished", step: "warm" });
    // Reopen signed files after the program ends. The normal verification path
    // rechecks the machine and runs this comparison inside its own lock too.
    opened = await openKit(dir, d.keys ?? KIT_KEYS);
    confirm();
    o.afterWarm = confirm;
  }
  if (o.resumeKit !== undefined && (opened.manifest.kit_id !== o.resumeKit || opened.dir !== dir)) {
    throw new CliError("verify_not_run", "The checked kit changed during this poll.", "not_found");
  }
  if (o.last) {
    requireVerifyReader(opened);
    const work = verifyWork(opened);
    const r = selectedWorker(opened);
    if (o.resumeKit !== undefined && (!r || r.kit_dir !== dir)) {
      throw new CliError("verify_not_run", "The verification record does not identify the checked kit folder.", "not_found");
    }
    if (r && detachedAlive(r)) {
      // The cache is shared by kit ID. Another copy's worker cannot describe this folder.
      // A fresh deploy treats verify_not_run as permission to start a new check.
      if (r.kit_dir !== opened.dir) {
        throw new CliError("kit_busy", "The running verification does not confirm this kit folder.", "refused",
          "Nothing new started. Check status with kit verify --last on the original kit and model folders.");
      }
      const kept = readVerifyModel(opened);
      const model = o.model === undefined ? undefined : modelFolder(o.model, env, opened.uk.model, !!opened.uk.private_model);
      if (r.warm_ref && model && !matchingWarm(opened, model, r.warm_ref, r.by)) {
        throw new CliError("kit_busy", "This process does not confirm the selected model folder.", "refused",
          "Check the original kit and model folders. Do not start another verification.");
      }
      // The previous record can survive until the child begins its measurement.
      const current = kept && r.started_ms > 0 && kept.started_ms >= r.started_ms;
      if (current && kept.kit_origin !== undefined && kept.kit_origin !== verifyOrigin(opened)) {
        throw new CliError("kit_busy", "The running verification does not confirm this copy of the kit.", "refused",
          "Wait for the check to finish. Review the original kit and model folders.");
      }
      if (model && current && model !== kept.folder) {
        const review = lastVerifyNext(opened.dir, kept.folder);
        throw new CliError("kit_busy", "A verification of another model folder is running.", "refused",
          "Nothing new started. Read the ongoing verification with " + nextLine(review), { next: [review] });
      }
      return runningResult(opened, work, r, model);
    }
  }
  const checked = await verifyCommand(dir, o, io, d, opened).catch((e: unknown) => {
    // Deploy treats verify_not_run as permission to warm and measure. A moved
    // model, changed driver or interrupted worker cannot erase a lost delivery.
    if (o.last && !o.post && e instanceof CliError && e.code === "verify_not_run" && !(e instanceof OtherKitHistory)) {
      checkNewVerification(opened);
    }
    throw e;
  });
  // Only the caller building the local display needs this context. JSON and
  // MCP carry the same saved report and decision fields as before.
  const { gpuRead: _gpuRead, shareable, engineCheck, folderIssue, ...v } = checked;
  // A private kit's verify program can quote the buyer's own files and folders in its note: the note stays in the
  // person's text (verifyText), and data says only the verdict.
  const said = opened.uk.private_model ? { program: { ...v.program, why: null } } : {};
  if (v.verification_issue === "copy_unconfirmed") {
    const next = v.post_unconfirmed
      ? kitKeySet(env) ? [] : [readRun(v.run_id, o.reportWorkspace)]
      : [verifyNext(opened.dir, o.model ? modelFolder(o.model, env, opened.uk.model, !!opened.uk.private_model) : null)];
    const data = { ...v, ...said, verified_here: false, verified_folder: null, serve_withheld: null };
    return { command: "kit verify", data, next, text: verifyText(v, next), exit: "refused" };
  }
  // On another engine build the numbers are not comparable: the lines that get the kit's engine come first.
  const next: Next[] = installSteps(v);
  const kitKey = kitKeySet(env);
  // The send names the folder these numbers measured: this verify's, else the one the kept result names (VERIFY_MODEL).
  if (v.post_unconfirmed) {
    if (!kitKey) next.push(readRun(v.run_id, o.reportWorkspace));
  } else if (!kitKey && !v.verification_issue && !v.posted && shareable) {
    const send = lastVerifyNext(v.kit_dir, v.model_folder ?? readVerifyModel(opened)?.folder, v.sha256);
    // A saved result with no known model cannot offer Send. Repeating the same read would never resolve it.
    if (send.arguments.post) next.push(send);
  }
  // The serve line names the folder those numbers measured, and only while it holds the same weights (servedFolder).
  let serve: ServeText | null = null;
  const result = countsVerified(v);
  const counts = !v.report_changed && result.ok;
  if (v.report_changed) next.push(lastVerifyNext(v.kit_dir, o.model ?? v.model_folder ?? undefined));
  if (counts || (!v.report_changed && result.why === "engine_differs" && v.fits.engine === "false")) {
    const found = servedFolder(opened, v.model_folder, o.model, env, o.resumeKit === undefined);
    // The numbers stand, for the engine they measured. The install lines (installSteps) are first in next already.
    const s = found.withheld === null && v.fits.engine === "false"
      ? { ...found, withheld: "engine_changed" as const, reason: `This machine's engine is another build now than the ${opened.manifest.order.engine} ${opened.manifest.order.engine_version} these numbers measured, so no serve line is given. Get that one back first.` }
      : found;
    // This result measures one kit. An update can switch its home before the printed command runs.
    const home = v.kit_dir;
    const u = opened.uk.serve;
    // The CLI's own lines, as kit serve and kit rollback give them, with --run: run as printed, they hold this terminal.
    const run = (name: "serve" | "rollback") => `${shellQuote(selfBin())} kit ${name} ${shellQuote(home)} --model ${shellQuote(s.folder ?? MODEL_ASK)} --run`;
    const ready = s.withheld === null && s.folder !== null;
    // A private kit warms only after its own verify passed on the folder (stepOn): its warm comes now, once, before its
    // serve. A public kit warmed before its verify, so it serves next.
    const warm = ready && opened.uk.private_model && opened.uk.warm ? warmNext(home, s.folder) : null;
    serve = { folder: s.folder, withheld: s.withheld, reason: s.reason, line: ready ? run("serve") : null, rollback: ready ? run("rollback") : null, health: u.health ? `http://127.0.0.1:${u.port}${u.health}` : null,
      ...(warm ? { warm: nextLine(warm) } : {}) };
    if (s.withheld === "folder_unknown") {
      const send = next.findIndex(n => n.arguments.post === true);
      if (send >= 0) next.splice(send, 1);
      if (v.post_unconfirmed) serve.reason = "The measured folder could not be confirmed.";
      else next.push(...s.next);
    } else if (ready) next.push(...(warm ? [warm] : []), serveNext(home, s.folder));
    else next.push(...s.next);
  }
  const withheld = folderIssue === "folder_changed" ? "weights_changed" : folderIssue === "binding_missing" ? "folder_unknown" : serve?.withheld ?? null;
  const data = { ...v, ...said, ...(folderIssue && { model_folder: null }), verified_here: counts, verified_folder: serve?.folder ?? null, serve_withheld: withheld };
  // Exit 3 unless it counts as verified here, as deploy ends: `kit verify KIT && kit serve KIT` never serves a kit that
  // did not pass. The numbers were read, so ok stays true.
  const send = next.find(carriesYes);
  return { command: "kit verify", data, text: verifyText({ ...checked, kitKey }, next, serve), ...(engineCheck && { engineCheck }), ...(next.length ? { next } : {}), ...(send && { ifYes: send }), ...(counts ? {} : { exit: "refused" as const }) };
}

export const KIT_COMMANDS: Command[] = [
  {
    words: ["kit", "check"],
    summary: "Check the kit signature, file sizes, SHA256 hashes and machine compatibility. Runs nothing. In JSON, made_for and this_machine mirror fit and fits. A fit describes compatibility only. model_matches describes the folder name. Use kit verify for weights and speed.",
    params: [DIR_PARAM, { ...MODEL_PARAM, description: "Compare the local weights folder name with the pinned revision. Defaults to RIGHTNOW_MODEL_DIR, then MODEL, then the Hugging Face cache. For a private kit, use exactly the selected files. Never sent." }],
    readOnly: true,
    async run(p) {
      only(p, ["model"]);
      return checkKit(positional(p, 2, "kit folder"), { model: str(p, "model") });
    },
  },
  {
    words: ["kit", "manifest"],
    summary: "Print a Kubernetes Deployment and Service without applying them. Use an image digest, python3 and a numeric non-root user for stock and optimized pods. Each pod checks the signed file list before serving. Readiness checks engine health. Optimized pods need a signed rightnow CLI (--cli). At each start they copy the kit to /tmp and verify it on their GPUs. Failure blocks all serving, including stock. A stalled rollout does not roll back automatically. Preserve both volumes to restore a retained revision. Begin with one pod, and raise replicas once it answers.",
    params: [
      DIR_PARAM,
      { name: "image", type: "string", required: true, description: "The kit's engine image as your cluster pulls it, by digest. Use registry/repo@sha256:DIGEST with 64 lowercase hexadecimal digits. Mirror it into your own registry first for a cluster with no internet." },
      { name: "name", type: "string", description: "The Deployment's and Service's name (default rightnow-kit-<run>)." },
      { name: "namespace", type: "string", description: "The namespace (default: kubectl's current one)." },
      { name: "replicas", type: "number", numeric: { integer: true, minimum: 1, maximum: 64, default: 1 }, description: "How many pods (1 to 64, default 1)." },
      { name: "kit-claim", type: "string", description: "Read-only PersistentVolumeClaim for the unchanged kit (default rightnow-kit). Include hidden manifest and signature. Exclude reports, links and extra files." },
      { name: "model-claim", type: "string", description: "Read-only PersistentVolumeClaim for weights (default rightnow-model)." },
      { name: "cli", type: "string", description: `Absolute signed CLI path in the image (default ${POD_CLI}). Optimized pods use it to verify and serve.` },
    ],
    readOnly: true,
    async run(p) {
      only(p, ["image", "name", "namespace", "replicas", "kit-claim", "model-claim", "cli"]);
      const o = { image: req(p, "image", "the engine image by digest"), name: str(p, "name"), namespace: str(p, "namespace"), replicas: num(p, "replicas", 1, 64), kitClaim: str(p, "kit-claim"), modelClaim: str(p, "model-claim"), cli: str(p, "cli") };
      const refused = kubeRefusal(o);
      if (refused !== null) throw usage(refused);
      const kit = await manifestKit(positional(p, 2, "kit folder"));
      const k = kubeManifest(kit, o);
      const pod = kit.uk.optimized ? { verify_in_pod: true, verify_s: null, verify_limit_s: programLimitS(kit, "verify"), cli: o.cli ?? POD_CLI } : { verify_in_pod: false };
      return { command: "kit manifest", data: { run_id: kit.manifest.run_id, name: k.name, namespace: k.namespace, manifest: k.yaml, rollback_line: k.rollback, kit_cache: kit.uk.optimized ? POD_CACHE : KIT_CACHE_DIR, ...pod, walked_on_gpu: false }, text: k.yaml.replace(/\n$/, "") };
    },
  },
  {
    words: ["kit", "warm"],
    summary: "Warm the GPU driver's cache before traffic. A private kit must first pass verification on that model folder.",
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
    summary: "Compare answers and speed without and with the kit on this GPU. Show parity first. With enough free memory, you can check answers while another program uses the GPU. Use an idle GPU for times. With --beside, compare against the same model's running local server. It stays up. A new deploy can download and verify a kit. Reports stay local unless you use --post. Each copy saves results under rightnow/verify/<kit id> in the original account's cache. " + VERIFY_CACHE_HELP + " On Linux, XDG_CACHE_HOME can save home disk space.",
    params: [
      DIR_PARAM,
      MODEL_PARAM,
      { name: "post", type: "boolean", description: "Send the numbers (rightnow-verify.v1: numbers, counts and closed words only) to the run." },
      { name: "last", type: "boolean", description: "Read progress or a saved result here without measuring. Include model to check the folder. While running, data.post_unrecorded true means the reporting choice is unknown. Otherwise see data.post. Status cannot change it or confirm delivery. Check data.phase, data.limit_s and data.seconds if present." },
      { name: "report-sha256", type: "string", description: "With --last --post, send only the reviewed report. Copy data.sha256 from --last --json. Review changes again. After a lost reply, require post_recovery set to review_required. Approve one retry separately with the same kit, model, original key and identical bytes." },
      { name: "retry-report", type: "boolean", description: "Approve one retry for unconfirmed delivery only. Require post_recovery set to review_required. Keep --last --post, --model and --report-sha256. Never use for a first send." },
      { name: "workspace", type: "string", description: "For a separately approved saved report only. Keep the original workspace slug and workspace-id together. Both must match before sharing." },
      { name: "workspace-id", type: "string", description: "Check the API workspace ID from whoami with workspace before sharing. Browser IDs can differ. Omit both for local reads." },
      { name: "no-send", type: "boolean", description: "Send nothing: the numbers are measured and kept on this machine only. Refused with --post, --report-sha256 and --retry-report." },
      { name: "detach", type: "boolean", description: "Start in the background on Linux. The check survives closing the terminal or SSH. Output stays in the kit's work folder. Read with --last. Always used over MCP." },
      { name: "whole", type: "boolean", description: "Run the full test for a measured comparison. It takes more requests and time. Only its result can be sent. Kits with one test always run it." },
      SECOND_PARAM,
      SOUNDS_PARAM,
      ...OWN_PARAMS,
      ALLOW_UNREAD_PARAM,
      AS_ROOT_PARAM,
      ...(BESIDE_LOOK.open ? BESIDE_PARAMS : []),
      ...(ENGINE_KITS.open ? [{ name: "line", type: "string" as const, description: "For a kit inside your engine, supply a local JSON file if your start command differs. Use {\"words\": [...], \"env\": {\"NAME\": \"value\"}, \"names\": [\"HF_TOKEN\"]}. List secrets by name only. Only the local kit check reads this file. Never sent." }] : []),
    ],
    booleans: ["post", "last", "retry-report", "detach", "no-send", "whole", "table-names", ALLOW_UNREAD_PARAM.name, AS_ROOT_PARAM.name, ...(BESIDE_LOOK.open ? ["yes"] : [])],
    readOnly: false,
    changesMachine: true,
    run: verifyArgs,
  },
  serverWords("rollback"),
];

export async function verifyArgs(p: Parsed, io: Io, d: KitDeps = {}): Promise<Result> {
  try {
    only(p, ["model", "post", "last", "report-sha256", "retry-report", "workspace", "workspace-id", "detach", "no-send", "whole", SECOND_PARAM.name, SOUNDS_PARAM.name, ...OWN_PARAMS.map(q => q.name), ALLOW_UNREAD_PARAM.name, AS_ROOT_PARAM.name, ...(ENGINE_KITS.open ? ["line"] : []), ...(BESIDE_LOOK.open ? BESIDE_PARAMS.map(b => b.name) : [])]);
  } catch (e) {
    // An unknown flag stays refused. Where a signed check names its inputs, give those names with the refusal.
    const dir = p.words[2];
    if (e instanceof CliError && p.words.length === 3 && dir?.trim()) {
      const kit = await openStep(dir, d.keys ?? KIT_KEYS);
      if (kit) checkInputs(kit, e);
    }
    throw e;
  }
  if (bool(p, "no-send") && (bool(p, "post") || str(p, "report-sha256") !== undefined || bool(p, "retry-report"))) {
    throw usage("--no-send sends nothing, so it cannot be used with --post, --report-sha256 or --retry-report.");
  }
  const slug = pinOf(p), id = expectedWorkspace(p);
  if ((slug === null) !== (id === undefined)) throw usage("Keep --workspace and --workspace-id together for a saved report.");
  return verifyKit(positional(p, 2, "kit folder"), {
    model: str(p, "model"), post: bool(p, "post"), last: bool(p, "last"),
    reportWorkspace: id && slug ? { id, slug } : undefined,
    reportSha256: str(p, "report-sha256"), retryReport: bool(p, "retry-report"),
    detach: bool(p, "detach"), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), asRoot: bool(p, AS_ROOT_PARAM.name), whole: bool(p, "whole"), second: str(p, SECOND_PARAM.name), sounds: str(p, SOUNDS_PARAM.name), requests: str(p, "requests"), table: str(p, "table"), tableNames: bool(p, "table-names"), line: str(p, "line"), beside: str(p, "beside"), keyFrom: str(p, "key-from"), yes: bool(p, "yes") || undefined, agreed: str(p, "agreed"),
  }, io, d);
}
