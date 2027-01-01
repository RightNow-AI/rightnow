import { callWords, everyLength, type Called, type Lengths, type SizeData } from "./step-papers.ts";
import { type Calls, DECODES, useData, useText, type UseIn } from "./step.ts";
import { passedHere } from "./step-check.ts";
import { timeData, timeWords, type CheckTime } from "./step-time.ts";
import { ROWS_ASK, ROWS_FORM, ROWS_SAYS } from "./step-rows.ts";
import { SOUNDS_ASK, SOUNDS_FORM, SOUNDS_SAYS } from "./step-sounds.ts";
import { wordLines, wordNotes, wordsOf, type StepEngine } from "./step-engine.ts";
import { atWork, atWorkWords } from "./step-engine-here.ts";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { bool, isRunPart, KIT_RUN_SELECTION_HINT, num, only, requireRunId, requireRunSelection, str, type Parsed } from "../core/args.ts";
import { kitPayHint } from "../api/client.ts";
import { kitKeySet } from "../auth/session.ts";
import { CliError, usage } from "../core/errors.ts";
import { hfStart } from "../hf-line.ts";
import { programKit } from "../own/road.ts";
import { runUntilDone, suppliedOrderPage } from "../core/human.ts";
import { downloadCommand, DOWNLOAD_WORKSPACE_PARAMS, observedSettings } from "../core/read-workspace.ts";
import { checkRunFiles } from "../core/run-settings.ts";
import { homeFolder, pathArg, positional } from "../core/files.ts";
import { awayLine, carriesYes, commandLine, nextLine, nextStep, personsScreen, selfBin, shellQuote, type Io, type Next, type Result } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import { activeProfile, withProfile } from "../profiles/context.ts";
import type { Command } from "../commands.ts";
import { VERDICTS, type Verdict } from "../verify/report.ts";
import { reachedWords, type GainReached } from "../verify/verdict.ts";
import { installSteps, type EngineLines } from "./engine.ts";
import { homeKit, readHome, resolveKitDir } from "./home.ts";
import { checkedWorker, kitOpensOnce, onLinuxHint, openKit, readDetached, requireLinux, unreadHint } from "./local.ts";
import { ID } from "./manifest.ts";
import { checkExpectedKit, EXPECT_KIT_PARAM, gpuNamed, kitForGpu, kitSelectionChanged, MANIFEST_FILE } from "./pull.ts";
import { ALLOW_UNREAD_PARAM, OtherKitHistory, RECEIPT_LOST, checkKit, countsVerified, deployWarmRef, engineText, homeModelStatus, lastVerifyNext, loadWords, serverKit, sharedLook, verifyKit, verifyLines, warmKit, type DeploySelection, type NotVerifiedWhy } from "./run.ts";
import { readRun, uncertainPost, unconfirmedReport } from "./verification-post.ts";
import { OTHERS_REACH, OTHERS_REACH_LINES } from "./step-serve.ts";
import { modelFilesMissing, SELECTION_REASONS, selectionDiffers, UNREAD_WHYS, type ModelFiles, type SelectionProblem } from "./weights.ts";
import { answeredYes } from "../core/yes.ts";
import { BACK } from "./way-back.ts";
import { forProject } from "./project-line.ts";
import { LOCAL_ONLY, needsFreeGpu, REAL_SYSTEM, relatedStart, selectionOf, startedHere, startKit, stopKit, stopLine, type StartSystem } from "./deploy-start.ts";

/**
 * `rightnow deploy RUN`: one deploy command, for a kit on the buyer's own GPUs. It takes
 * the kit from paid to ready to serve in the order the guide gives (pull, check, warm, verify) and stops at the first
 * step that needs a person or time: while it verifies, follow the returned read-only poll.
 * A machine that can never serve the kit ends that loop with exit 8: kit_os off Linux, before anything is pulled, and
 * kit_does_not_fit after the check when the GPU or the engine differs. Fewer free GPUs than the kit needs ends it with
 * exit 8 too (needs_free_gpu), as the person's step: they stop what serves there. A verify that did not pass ends it with
 * exit 3. Verify runs detached (it can take hours) and is read again on the next call. It never stops the person's
 * server. When the kit is ready it gives the Start beside line, or a switch when the kit needs every GPU here; --start
 * --yes, typed in the person's own shell, starts the kit on 127.0.0.1 and its own port (deploy-start.ts), and --stop
 * stops only that kit.
 */

export type DeployState = "verifying" | "needs_model" | "needs_input" | "does_not_fit" | "not_verified" | "ready" | "needs_check";
type StepResult = "done" | "skipped" | "started";

/** Each step is the kit command's own code; tests stand in for them. */
export interface DeploySteps {
  /** The same local kit reader as Check, including for an isolated fixture. */
  open?(dir: string): ReturnType<typeof openKit>;
  /** Reopen the background worker record for each status comparison. */
  detached?(kitId: string): ReturnType<typeof readDetached>;
  pull(id: string, dir: string, io: Io, gpu?: string, noSend?: boolean, existingOnly?: boolean, expectKit?: string): Promise<Result>;
  check(dir: string, model: string | undefined, io?: Io, selection?: DeploySelection): Promise<Result>;
  warm(dir: string, model: string, io: Io, allowUnread?: boolean): Promise<Result>;
  verifyLast(dir: string, model: string, io: Io, resumeKit?: string): ReturnType<typeof verifyKit>;
  /** `send` true (--post): the verify sends its numbers when it ends. Otherwise it keeps them here. */
  verifyStart(dir: string, model: string, io: Io, allowUnread?: boolean, send?: boolean, warmRef?: string): Promise<Result>;
  line(name: "serve" | "rollback", dir: string, model: string, io: Io, resumeKit?: string): Promise<Result>;
  /** The first look of a step kit, in this terminal, after the person's own yes here. Without it none is offered. */
  look?: { ask(question: string, signal?: AbortSignal): Promise<boolean | null>; run(dir: string, model: string, io: Io, stepGpus?: number[]): Promise<Result> };
}

export async function pullWithCommand(id: string, dir: string, io: Io, gpu?: string, noSend = true, existingOnly = false, expectKit?: string): Promise<Result> {
  const { find } = await import("../commands.ts");
  const { parse } = await import("../core/args.ts");
  // A deployment must confirm the server's selection even with a local copy.
  const args = ["kit", "pull", id, "--dir", dir, "--refresh", ...(gpu !== undefined ? ["--gpu", gpu] : []),
    ...(expectKit !== undefined ? ["--expect-kit", expectKit] : []), noSend ? "--no-send" : "--post"];
  const command = existingOnly ? (await import("../remote.ts")).kitPullCommand({ existingOnly: true }) : find(["kit", "pull"])!.cmd;
  return command.run(parse(args, new Set(command.booleans)), io);
}

const REAL: DeploySteps = {
  pull: pullWithCommand,
  // It tells what the model folder lacks and goes on: deploy reads the GPU, the engine and a kept verify before that.
  check: (dir, model, io, selection) => checkKit(dir, { model, tell: true, io, ...selection }),
  warm: (dir, model, io, allowUnread) => warmKit(dir, { model, io, allowUnread }),
  verifyLast: (dir, model, io, resumeKit) => verifyKit(dir, { model, post: false, last: true, resumeKit }, io),
  // Under --post the verify deploy starts sends its numbers to the run itself when it ends, so the console reads
  // "Verified on your GPUs" with no other command. It is sent once: --last reads posted after it.
  verifyStart: (dir, model, io, allowUnread, send = false, warmRef) => verifyKit(dir, { model, post: send, last: false, detach: true, allowUnread, warmRef }, io),
  line: (name, dir, model, io, resumeKit) => serverKit(name, dir, { model, io: { ...io, json: true }, resumeKit }),
  look: { ask: answeredYes, run: (dir, model, io, stepGpus) => verifyKit(dir, { model, post: false, last: false }, io, { stepGpus }) },
};

/**
 * A step kit after its pull and its check: what comes next on this machine, one line at a time. Its own check holds the
 * GPUs for minutes, so it starts only by the person's yes: typed here at their own terminal (lookHere), or as a line of
 * its own that a coding agent runs after it. `ask`: this same deploy with a place for the model's folder.
 * `same`: this same deploy with the model's folder, for after that check.
 */
function stepDeploy({ data, next: after }: Result, kitDir: string, ask: string, same: (model: string) => Next, end: (state: DeployState, data: Record<string, unknown>, text: string, more?: Partial<Result>) => Result): Result {
  const c = record(data), kind = { kit_kind: "step", kit_id: c.kit_id }, dir = { name: "dir", value: kitDir }, model = typeof c.model_folder === "string" ? c.model_folder : null, m = marks();
  // Null: only its own check says it, and that is the next step here.
  if (c.runs_here === false || record(c.this_machine).gpu === "false") {
    // The same two steps as kit check gives: one on the kit's machine, and one here where that machine has no internet.
    const [away, pack] = after ?? [];
    return end("does_not_fit", { ...kind, order: c.order, this_machine: c.this_machine, next_step: c.next_step }, [`${m.going} The kit is here and as signed. This computer cannot run it.`, ...(away ? [`Next, on ${away.run_on}:`, `  ${awayLine(away)}`] : []),
      ...(pack ? ["If that machine has no internet, this makes one file to carry there:", `  ${nextLine(pack)}`] : [])].join("\n"), { exit: "machine", ...(after && { next: after }) });
  }
  // A kit that goes into the person's own engine: another engine than its own is as another GPU.
  const e = c.engine as (StepEngine & { fit: string; says: string; before_yes: string }) | undefined, engine = record(c.this_machine).engine;
  if (e && engine !== "true") return end(engine === "false" ? "does_not_fit" : "needs_check", { ...kind, fit: e.fit, next_step: c.next_step }, `${m.going} The kit is here and as signed. It ${engine === "false" ? e.says : `was not checked here: ${e.says}`}.\n${String(c.next_step)}`, engine === "false" ? { exit: "machine" } : { next: [nextStep(["kit", "serve"], dir, {})] });
  const gpu = record(c.uses_gpus), selection = typeof gpu.says === "string" ? { uses_gpus: c.uses_gpus } : {};
  const prefix = typeof gpu.in_front === "string" ? gpu.in_front + " " : "";
  const whole = c.whole_needed === true, get = typeof c.download_line === "string" ? c.download_line : null, help = typeof c.download_help === "string" ? c.download_help : null;
  // The lines for their own program are no secret until then: whoever has to plan the change reads them now.
  const later = c.after_check === undefined ? selection : { ...selection, after_check: c.after_check };
  // Said before the model's files are fetched and before the check, by the kit's own numbers and this machine's card.
  const fills = typeof c.fills_card === "string" ? c.fills_card : null, fillsLines = fills === null ? "" : `\n${fills.replaceAll(". ", ".\n")}`, own = nextStep(["kit", "serve"], dir, { model: model ?? MODEL_ASK });
  // As for a kit with a server of the older form: the same command again with the one value that is missing, and no next step that would only come back here.
  if (model === null) return end("needs_model", { ...kind, ...later, model: c.model, input: { name: "model", flag: "--model", value: "model_dir", line: prefix + ask }, ...(get !== null && { download_line: get }), ...(get !== null && help !== null && { download_help: help }), ...(fills !== null && { fills_card: fills }) },
    `${m.wait} The kit is here and as signed.${fillsLines}\n${get === null ? "Give the folder of your own model, in the version that the run was given." : `Give the folder with the model's files. Where they are not here yet, this gets them:\n  ${get}${help === null ? "" : `\n${help}`}`}\nNext: ${prefix}${ask}`);
  // Its own check could not finish here, and the same one ends in the same place: the lines, with that said first.
  const open = typeof c.not_measured === "string" ? c.not_measured : null;
  if (open === null && !passedHere(typeof c.checked_here === "string" ? c.checked_here : null)) {
    const second = record(c.second), inputs = [
      ...(c.needs_sounds === true ? [{ name: "sounds", flag: "--sounds", value: "sounds_dir", says: SOUNDS_SAYS, form: SOUNDS_FORM, marker: SOUNDS_ASK }] : []),
      ...(c.needs_rows === true ? [{ name: "requests", flag: "--requests", value: "requests_file", says: ROWS_SAYS, form: ROWS_FORM, marker: ROWS_ASK }] : []),
      ...(typeof second.repo === "string" && second.saved !== true ? [{ name: "second", flag: "--second", value: "second_dir", says: "The check needs a second model. Give its folder once with --second.", form: `The files of ${second.repo} at revision ${second.revision}.`, marker: "<second model folder>" }] : []),
    ];
    if (!inputs.length && record(c.this_machine).fits_beside === true && after?.[0]) {
      const step = String(c.next_step), takes = typeof c.verify_s === "number" ? timeData("verify", { s: c.verify_s, most_s: c.verify_most_s as CheckTime["most_s"] }) : {};
      const other = record(c.other_card).says;
      const words = after[1] ? (typeof other === "string" ? `This kit was ${other}. ` : "") + sharedLook(after[0]) : step;
      return end("needs_check", { ...kind, ...later, checked_here: c.checked_here, ...takes, next_step: step }, `${m.going} The kit is here and as signed. ${words}\n${verifyLines(after[0], after[1], prefix)}`, { next: [...after, same(model)] });
    }
    if (c.verify_whole_s === null) return end("needs_check", { ...kind, ...selection, checked_here: c.checked_here, next_step: c.next_step }, `${m.going} The kit is here and as signed. ${String(c.next_step)}${c.serve_by_yes === true ? `\nIt starts only by your own yes, and this asks for it: ${prefix}${nextLine(own)}` : ""}`, c.serve_by_yes === true ? { next: [own] } : {});
    const check = nextStep(["kit", "verify"], dir, { model, whole: whole || undefined, ...Object.fromEntries(inputs.map(i => [i.name, i.marker])) });
    const takes: CheckTime = { s: Number(whole ? c.verify_whole_s : c.verify_s), most_s: (whole ? c.verify_whole_most_s : c.verify_most_s) as CheckTime["most_s"] }, needs = `${whole ? "the kit was refused here, and its whole test decides. It" : "the kit's own check"} needs its GPUs free for about ${timeWords(takes)}.${typeof c.verify_why === "string" ? ` ${c.verify_why}.` : ""}${inputs.map(i => ` ${i.says}`).join("")}${e ? ` ${e.before_yes}` : ""}`, asks = `Ask the person first: ${needs}`;
    const facts = { ...kind, ...later, checked_here: c.checked_here, ...timeData("verify", takes), ...(fills !== null && { fills_card: fills }) };
    const next_step = fills === null ? asks : `${asks} ${fills}`;
    const text = `${m.going} The kit is here and as signed. ${personsScreen() ? `${needs[0]!.toUpperCase()}${needs.slice(1)}` : asks}${fillsLines}`;
    // A missing file also blocks a check that fits beside a running server. Keep its template out of next.
    if (inputs.length) {
      const [first, ...also] = inputs.map(({ name, flag, value, says, form }) => ({ name, flag, value, says, form }));
      const input = { ...first, ...(also.length > 0 && { also }), line: prefix + nextLine(check, true) };
      return end("needs_input", { ...facts, input, next_step: `${next_step} Ask for the paths in data.input. With permission, fill in data.input.line and run it. Once the check passes, repeat this deploy.` },
        [text, ...inputs.map(i => i.form), `Next: ${prefix}${nextLine(check)}`].join("\n"));
    }
    return end("needs_check", { ...facts, next_step: `${next_step} After a yes run data.if_yes, then this same deploy again.` }, `${text}\nNext: ${prefix}${nextLine(check)}${fills !== null && c.serve_by_yes === true ? `\nOr without the check, by your own yes: ${prefix}${nextLine(own)}` : ""}`, { ifYes: check });
  }
  if (e) {
    const words = wordsOf(kitDir, e), now = atWork(kitDir, e), notes = wordNotes(words, e, process.env);
    return end("ready", { ...kind, ...selection, switch: false, lines: {}, kit_dir: kitDir, words, adds: e.adds, notes, ...now, way_back: BACK.engine }, [`${m.done} The kit is here, and its own check passed on this machine. Start your own engine as ever, with one word of the kit's:`, ...(typeof gpu.says === "string" ? [gpu.says] : []), ...wordLines(words, e), ...notes, `Now: ${atWorkWords(now, e.name)}.`, BACK.engine].join("\n"));
  }
  if (c.serve === null) {
    // kit check looked which Python the kit works in here.
    const at: UseIn = { ...(typeof c.use_python === "string" && { use_python: c.use_python }), ...(typeof c.use_needs === "string" && { use_needs: c.use_needs }) }, called = c.called as Called[] | undefined, calls: Calls = existsSync(join(kitDir, DECODES)) ? "writes" : called;
    const sizes = Object.fromEntries(["sizes", "sizes_say", "sizes_not_judged", "mix"].filter(k => c[k] !== undefined).map(k => [k, c[k]])) as SizeData;
    return end("ready", { ...kind, lines: {}, kit_dir: kitDir, inputs: c.inputs, ...sizes, ...(called && { called }), ...(c.other_rows !== undefined && { other_rows: c.other_rows }), ...(c.lengths !== undefined && { lengths: c.lengths }),
      ...selection, ...useData(kitDir, model, at, calls), ...(open !== null && { checked_here: c.checked_here, not_measured: open }) },
      [...(open !== null ? [`${m.going} The kit is here and as signed. It has no server.`, open.replaceAll(". ", ".\n")] : [`${m.done} The kit is here, and its own check passed on this machine. It has no server.`]),
        ...(typeof gpu.says === "string" ? [gpu.says] : []), ...useText(kitDir, model, at, calls, sizes), ...everyLength(c.lengths as Lengths | undefined), ...callWords(c as Parameters<typeof callWords>[0])].join("\n"));
  }
  const line = nextStep(["kit", "serve"], dir, { model });
  // It needs the memory of its GPUs, and 8000 is often the port of the server that stands on them.
  return end("ready", { ...kind, ...selection, switch: true, port: 8000, address_note: OTHERS_REACH, lines: { start_here: prefix + nextLine(line, true).replace(/ --json$/, "") }, way_back: BACK.server },
    `${m.done} The kit is here, and its own check passed on this machine. It needs its GPUs free,\nso first stop what serves on them. Then start it in your own terminal:\n  ${prefix}${nextLine(line)}\nIt takes port 8000. Where another server keeps that port, add -- --port N.\n${BACK.server}\n${OTHERS_REACH_LINES}`, { starts: line });
}

/**
 * The first look in this terminal, where a person sits at it: their yes to the one question starts it, and any other answer
 * leaves the line for later. Null: nobody is asked. Not offered where the check could not start on this GPU as it is now, and
 * where it needs more than a yes: the whole test, the person's recordings or requests, a second model, or their own engine.
 */
async function lookHere(c: Record<string, unknown>, steps: DeploySteps, person: boolean, kitDir: string, io: Io): Promise<Result | null> {
  const here = record(c.this_machine);
  if (!person || here.gpu === "false" || here.memory_taken === true || here.fits_beside === true || !steps.look || c.runs_here === false || typeof c.model_folder !== "string" || passedHere(typeof c.checked_here === "string" ? c.checked_here : null) ||
      c.verify_whole_s === null || c.not_measured !== undefined || c.whole_needed === true || c.needs_sounds === true || c.needs_rows === true || c.second !== undefined || c.engine !== undefined) return null;
  const order = record(c.order), n = order.gpu_count === 1 ? "the GPU" : `${String(order.gpu_count)} GPUs`;
  io.err([`${marks().going} The kit is here and as signed. Now its own check, a first look beside ${record(c.judged).beside === "library" ? "the original" : "a tuned engine"}.`, `It needs ${n} free for about ${timeWords({ s: Number(c.verify_s), most_s: c.verify_most_s as CheckTime["most_s"] })} and sends nothing.`, ...(typeof c.verify_why === "string" ? [`${c.verify_why}.`] : []),
    ...(typeof c.fills_card === "string" ? [c.fills_card.replaceAll(". ", ".\n")] : [])].join("\n"));
  const cards = record(c.uses_gpus).gpus;
  return await steps.look.ask("Start it now? [y/N] ", io.signal) ? steps.look.run(kitDir, c.model_folder, io, Array.isArray(cards) ? cards : undefined) : null;
}

const ON_WORDS = ["here", "rightnow"] as const;

/** Where a person's next line asks for the model's folder. */
const MODEL_ASK = "<model folder>";

/** Where a start line asks for a port: the kit's own is taken here, and so is every port PORT_SPAN above it. */
const FREE_PORT_ASK = "<free port>";
/** How far above the kit's own port ready looks for a free one. */
const PORT_SPAN = 100;

/** What keeps a private kit's folder from its selection, as kit check's data says it; null: nothing was said. */
function heldSelection(checked: Record<string, unknown>): SelectionProblem | null {
  const reason = SELECTION_REASONS.find((r) => r === checked.model_selection);
  if (reason === undefined) return null;
  // Where, as kit check's data says it: a closed reason and a depth, never the entry's name.
  const at = record(checked.model_selection_at);
  const depth = typeof at.depth === "number" && Number.isSafeInteger(at.depth) && at.depth >= 0 ? at.depth : 0;
  const why = reason === "unread" ? UNREAD_WHYS.find((w) => w === at.reason) : undefined;
  return { reason, at: ".", depth, ...(why ? { why } : {}) };
}

/**
 * The reporting choice as every deploy line says it, never left out: a copied line can run on another machine, under an
 * older CLI that sends when the line names no choice.
 */
const reporting = (noSend: boolean) => (noSend ? { "no-send": true } : { post: true }) as { "no-send"?: true; post?: true };

/** The line that picks the deploy up again, with the flags this call was given. */
const again = (id: string, dir: string | undefined, model: string | undefined, gpu: string | undefined, noSend: boolean, backgroundWarm = false, expectKit?: string): Next =>
  nextStep(["deploy"], { name: "id", value: id }, {
    dir: dir || undefined, model: model || undefined, gpu: gpu || undefined, "expect-kit": expectKit,
    ...reporting(noSend), "background-warm": backgroundWarm || undefined,
  });

// A command copied to the GPU machine uses its launcher and folders. Keep the original download checks.
function onGpuMachine(id: string, gpu: string | undefined, noSend: boolean, expectKit?: string): string {
  const step = again(id, undefined, undefined, gpu, noSend, false, expectKit);
  return awayLine(step, true);
}

/** kit_os's sentence: deploy's steps run on the Linux machine with the GPUs, and nowhere else. It is said of the command: no kit is known yet. */
const LINUX_ONLY = "rightnow deploy runs only on Linux, on the machine with the GPUs.";

const packLine = (kit: string) => nextLine(nextStep(["kit", "pack"], { name: "kit", value: kit }), true);

/** Packing by run downloads again. Only pull can keep a GPU, a kit and the original file checks. */
const carryWords = (id: string, gpu: string | undefined, expectKit: string | undefined, noSend: boolean, mcp: boolean): string => {
  const pull = nextStep(["kit", "pull"], { name: "id", value: id }, { dir: mcp ? "KIT_HOME" : undefined, gpu, "expect-kit": expectKit, ...reporting(noSend) });
  const a = pull.arguments, line = nextLine(pull, true);
  if (mcp || gpu || expectKit || a.workspace || a["workspace-id"] || a["expect-files"]) {
    // The other machine's shell line ends here. A local MCP download needs the approved absolute folder.
    const here = mcp ? "From this machine, ask before downloading and packing. Use the approved absolute folder for KIT_HOME" : "To download the selected kit here";
    return ` ${here}: ${line}. For a computer without internet, replace KIT_DIR with the exact folder from that download (data.kit_dir): ${packLine("KIT_DIR")}.`;
  }
  return ` The kit can also go there from this computer. As one file, for a computer without internet: ${packLine(id)}. Or as a folder: ${line}. Its answer says whether that folder can be copied there.`;
};

/**
 * kit_does_not_fit, after the check: the GPU or the engine differs from the one the kit was made for, so running the same
 * line again here changes nothing. The message says what it was made for. The hint says, by cause, where to run it (a
 * machine with that GPU) or what to install first (that engine build). error.data keeps what the result said before.
 * Only keep the GPU type the person selected. Never select one from the current machine.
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
  const selection = o.again.arguments.gpu;
  const selected = typeof selection === "string" && typeof order.gpu_name === "string" && kitForGpu(order.gpu_name, selection)
    ? selection : undefined;
  const selectedKit = o.again.arguments["expect-kit"];
  const hint = fit.gpu === "false"
    ? `Nothing was started. This machine's GPU is not the one the kit was made for, so running it again here changes nothing. Run ${onGpuMachine(o.id, selected, o.again.arguments.post !== true, typeof selectedKit === "string" ? selectedKit : undefined)} on a Linux machine with ${gpu ?? `the GPU it was made for (${which})`}.`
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

/** Offer the same deploy after a checked purchase step or confirmed clearing. Preserve other pull refusals. */
function payAgain(e: unknown, id: string, same: Next): unknown {
  if (!(e instanceof CliError) || (e.code !== "kit_not_bought" && e.code !== "payment_not_cleared")) return e;
  if (e.data?.owner_only === true) return e;
  // The pull did not receive a usable purchase link. Never reconstruct one, or suggest a deploy.
  if (e.code === "kit_not_bought" && !e.human) return e;
  const opensUtc = typeof e.data?.opens_utc === "string" ? e.data.opens_utc : null;
  const lock = typeof e.data?.kit_lock === "string" ? e.data.kit_lock : undefined;
  const clearing = opensUtc !== null && (lock === undefined || lock === "clearing");
  if (e.code === "payment_not_cleared" && !clearing) return e;
  // A clearing payment has no human block. Keep the page of the original workspace.
  const page = suppliedOrderPage(e.human?.link ?? ("kitPage" in e ? e.kitPage : undefined), id);
  const hint = kitPayHint(e.code, id, { opensUtc, again: nextLine(same, true), page });
  return new CliError(e.code, e.message, e.exit, hint, { data: e.data, human: e.human, next: [runUntilDone(id), same] });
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
    homeKit(dir, h.current, h.run_id);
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
function stepLines(log: readonly { step: string; result: StepResult }[], pulled: Record<string, unknown>, checked: Record<string, unknown>, verify: string | null, sends: boolean | null = null): string[] {
  const m = marks();
  const order = record(checked.order);
  const fit = record(checked.fits);
  const gpu = typeof order.gpu_name === "string" && typeof order.gpu_count === "number" ? `${order.gpu_count}x ${order.gpu_name}` : null;
  const engine = typeof order.engine === "string" && typeof order.engine_version === "string" ? `${order.engine} ${order.engine_version}` : null;
  const made = gpu === null || engine === null ? "" : fit.gpu === "true" && fit.engine === "true" ? `, fits ${gpu} and ${engine}` : `, made for ${gpu} with ${engine}`;
  const kit = typeof pulled.kit_id === "string" ? pulled.kit_id : "the kit";
  const files = typeof pulled.files === "number" ? `, ${pulled.files} file${pulled.files === 1 ? "" : "s"}` : "";
  const list: [string, string, string][] = [];
  for (const s of log) {
    if (s.step === "pull" && s.result === "done") list.push([m.done, "Pulled", `${kit}${files}`]);
    if (s.step === "check") list.push([m.done, "Checked", `all as signed${made}`]);
    if (s.step === "warm") list.push(s.result === "done" ? [m.done, "Warmed", "once, before traffic"]
      : s.result === "started" ? [m.going, "Warm", "in the background before measurement"]
      : [" ", "Warm", "skipped: this kit has no warm step"]);
    if (s.step === "verify" && s.result === "started" && verify) {
      list.push([m.going, "Verify", verify]);
      // The read-only poll always carries --no-send. It cannot change a running worker's choice.
      if (sends) list.push([" ", "", SENDS_WORDS], ...SENDS_WHAT.map((w): [string, string, string] => [" ", "", w]));
      else list.push([" ", "", sends === false ? "Measurements stay on this machine." : "Reporting choice unknown."]);
    }
  }
  const keyed = rows(list.map(([, k, v]) => [k, v] as const), "");
  return keyed.map((line, i) => `${list[i]![0]} ${line}`);
}

/** What the verify deploy starts under --post does with its numbers, said before it ends. */
export const SENDS_WORDS = "sends its numbers to the run when it ends";
/** What those numbers hold, said with them: the GPU, its driver, the engine, timings and loads, and never anything of the person's. */
export const SENDS_WHAT = ["GPU, driver, engine version, timings, counts and loads.", "No prompts, outputs, weights, paths or names.",
  "The status command sends nothing. It cannot change that choice."] as const;

/**
 * How long an agent waits before the next status read, in seconds: the verify ends
 * by itself, and reading it sooner only reads the same running state. data.poll_after_s.
 */
export const VERIFY_POLL_S = 60;

/** Where a running verify is, as `kit verify --last` reads it (kit/run.ts runningResult), in a person's words. */
const PHASE_WORDS: Record<string, string> = { checking: "checking", warming: "warming the kit", measuring: "measuring", finishing: "reading its result" };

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
  latest: unknown; unconfirmed: boolean; reached: GainReached | null;
} {
  const p = record(verified.program);
  const program = typeof p.verdict === "string" ? p.verdict : null;
  const note = typeof p.why === "string" && p.why !== "" ? p.why : null;
  const server = typeof verified.verdict === "string" ? (VERDICTS.includes(verified.verdict as Verdict) ? (verified.verdict as Verdict) : "unknown") : null;
  const pr = record(verified.priced);
  const missing = Array.isArray(pr.missing) ? pr.missing.filter((n): n is number => typeof n === "number") : [];
  const unconfirmed = Array.isArray(pr.unconfirmed) && pr.unconfirmed.length > 0;
  // The GPU can disappear between kit check and verify --last. A later reading cannot
  // override an earlier failure. Older results with no fits retain the initial reading.
  const latest = record(verified.fits).gpu;
  const gpu = fits.gpu === "false" || latest === "false" ? "false"
    : fits.gpu === "true" && (latest === undefined || latest === "true") ? "true" : "unknown";
  const counts = countsVerified({
    program: { verdict: (program ?? "failed") as Verdict, why: null }, verdict: server,
    priced: Array.isArray(pr.loads) ? { loads: [], missing } : null, fits: { gpu },
    verification_issue: verified.verification_issue === "copy_unconfirmed" ? "copy_unconfirmed" :
      verified.verification_issue != null ? "report_mismatch" : undefined,
  });
  const { percent, in_flight } = record(verified.gain_reached);
  const reached = counts.ok && typeof percent === "number" && typeof in_flight === "number" ? { percent, in_flight } : null;
  return { program, note, server, posted: verified.posted === true, missing, latest, unconfirmed, reached, ok: counts.ok, why: counts.why };
}

/** Only the local driver check can return the exact command before opening the kit. */
class LocalGpuUnread extends CliError {}

/** `rightnow deploy`: every step it takes reads the kit, and the kit's files are hashed once for all of them (kitOpensOnce). */
export function deploy(o: Parameters<typeof deployOnce>[0], steps = REAL, system = REAL_SYSTEM): Promise<Result> {
  const keepHere = o.resumeKit !== undefined || o.post !== true || kitKeySet(process.env);
  return kitOpensOnce(() => {
    const profile = activeProfile();
    // Use the sign-in for the download and its continuations. Verification
    // and local commands share the same machine cache across profiles.
    return profile ? withProfile(undefined, () => deployOnce(o, steps, system, profile)) : deployOnce(o, steps, system);
  }).catch((e: unknown) => {
    if (e instanceof LocalGpuUnread) throw e; // A poll still carries its original --resume-kit.
    // A status read never offers a download, new measurement or an unguarded deployment retry.
    if (o.resumeKit !== undefined && e instanceof CliError) {
      throw new CliError(e.code, e.message, e.exit,
        "This poll started nothing. Check the original kit and model folders before continuing.", { data: e.data });
    }
    // A fresh destination or GPU is a manual choice. Never retry a local deploy as a pull that reports.
    if (!keepHere || !(e instanceof CliError)) throw e;
    if (e.code === "answer_lost" && e.data?.post_unconfirmed) {
      const { retry_after_s } = uncertainPost(e.data.retry_after_s);
      throw new CliError(e.code, e.message, e.exit, unconfirmedReport(undefined, retry_after_s), { data: e.data, retry: false });
    }
    // This command's own words for another system: its lines send nothing, and none of them is a retry here.
    if (e.code === "kit_os" && e.message === LINUX_ONLY) throw e;
    const pull = e.next?.some((n) => n.tool === "rightnow_kit_pull");
    if (!pull && !e.hint?.includes("rightnow kit pull ")) throw e;
    const hint = e.code === "kit_not_offered"
      ? "Check which GPU this kit needs. Repeat the same deploy on that machine with --gpu corrected and --no-send."
      : "Leave the original folder alone. Repeat the same deploy with --no-send and set --dir to a new, empty folder only you can write to.";
    const next = e.next?.filter((n) => n.tool !== "rightnow_kit_pull");
    throw new CliError(e.code, e.message, e.exit, hint, { data: e.data, human: e.human, next: next?.length ? next : undefined });
  });
}

// Pull may return a path through a parent link. Check resolves it to the installed folder.
function sameCheckedFolder(requested: string, checked: string): boolean {
  if (requested === checked) return true;
  try { return realpathSync(requested) === checked; } catch { return false; }
}

async function deployOnce(o: { id: string; expectKit?: string; backgroundWarm?: boolean; dir?: string; model?: string; resumeKit?: string; on?: string; gpu?: string; io: Io; start?: boolean; yes?: boolean; stop?: boolean; stopInstance?: string; port?: number; allowUnread?: boolean; post?: boolean; noSend?: boolean },
  steps: DeploySteps, system: StartSystem, profile?: ReturnType<typeof activeProfile>): Promise<Result> {
  const online = <T>(make: () => T): T => profile ? withProfile(profile, make) : make();
  checkExpectedKit(o.expectKit);
  if (o.expectKit !== undefined && o.stop) throw usage("--stop uses the original launch record. Keep the Stop command unchanged.");
  if (o.on !== undefined && !(ON_WORDS as readonly string[]).includes(o.on)) throw usage("--on takes here or rightnow.");
  // Nothing is sent without --post. --no-send says the same aloud: older lines carry it, and it changes nothing.
  if (o.post && o.noSend) throw usage("--no-send and --post do not go together.", "Leave both out to keep measurements and error reports here. Use --post only with the person's yes to sending them.");
  if (o.post && (o.resumeKit !== undefined || o.stop)) throw usage("--post applies to a new deployment check only.", "A status or stop command sends nothing. Use it exactly as printed.");
  // A key can download but cannot post. Choose the existing local-only path before any
  // warm, and keep --no-send on retries even if another shell later runs the printed line.
  const key = kitKeySet(process.env);
  const polling = o.resumeKit !== undefined;
  if (o.backgroundWarm && (polling || o.start || o.stop || o.yes || o.stopInstance !== undefined || o.port !== undefined)) {
    throw usage("--background-warm only applies to a new deployment check. Leave it off a status, start or stop command.");
  }
  if (polling && (typeof o.resumeKit !== "string" || !/^[0-9a-f]{64}$/.test(o.resumeKit) ||
      !o.dir || !isAbsolute(o.dir) || resolve(o.dir) !== o.dir || !o.model || !isAbsolute(o.model) || resolve(o.model) !== o.model ||
      o.start || o.yes || o.stop || o.stopInstance !== undefined || o.port !== undefined || o.allowUnread || (o.on && o.on !== "here"))) {
    throw usage("--resume-kit needs the verification reference from the previous command and the exact absolute --dir and --model folders. It only reads verification status.");
  }
  const noSend = polling || key || o.post !== true;
  // A status poll and a key hand on no read of their own. Any other deploy may, and only --post offers a send.
  const quiet = polling || key;
  if (o.on === "rightnow") throw new CliError("not_open_yet", "RightNow does not host kits. A kit runs on your own GPUs.", "usage", `${nextLine(online(() => again(o.id, undefined, undefined, o.gpu, noSend, false, o.expectKit)))} deploys on this machine.`);
  // --start and --yes are typed together, after the person said yes: neither implies the other, and nothing sets them.
  // The refusal names this call's line with both, as deploy builds its start line.
  if (o.start === true && o.yes !== true) {
    const both = nextLine(nextStep(["deploy"], { name: "id", value: o.id }, {
      ...(o.dir ? { dir: o.dir } : {}), ...(o.model ? { model: o.model } : {}), ...(o.gpu ? { gpu: o.gpu } : {}), "expect-kit": o.expectKit, start: true, yes: true,
      ...(o.port !== undefined ? { port: String(o.port) } : {}), ...reporting(noSend),
    }));
    throw Object.assign(usage("--start needs --yes with it.", `Type both only after the person said yes to starting the kit: ${both}`), { person: `Type both once you are sure: ${both}` });
  }
  if (o.yes === true && o.start !== true) throw usage("--yes goes with --start only.");
  if (o.stopInstance !== undefined && (o.stop !== true || typeof o.stopInstance !== "string" || !/^[a-f0-9]{32}$/.test(o.stopInstance))) {
    throw usage("Use --stop-instance only with --stop and the value printed for that start.");
  }
  if (o.stop === true && o.start === true) throw usage("--stop and --start do not go together.");
  if (o.port !== undefined && o.start !== true) throw usage("--port goes with --start only.");
  // HOME as it is now (homeFolder): os.homedir() under Bun on Linux keeps the start-up home, so a changed HOME was not
  // followed and the kit went to another folder than ~/rightnow/RUN names.
  const dir = resolve(pathArg(o.dir ?? join(homeFolder(), "rightnow", o.id)));
  if (o.stop === true) return stopKit({ id: o.id, kitDir: dir, io: o.io, instance: o.stopInstance }, system);
  // The same deploy, as typed on the Linux machine with the GPUs: its own default folder, and the GPU type when given.
  const there = () => online(() => onGpuMachine(o.id, o.gpu, noSend, o.expectKit));
  const carry = (folder?: string) => folder
    ? ` From this machine, pack this checked folder for offline use only with permission: ${packLine(folder)}.`
    : online(() => carryWords(o.id, o.gpu, o.expectKit, noSend, o.io.entry === "mcp"));
  // Off Linux nothing is pulled: the kit can never run here, so exit 8 ends an agent's loop at once, with the way there.
  requireLinux(null, system.platform, LINUX_ONLY, onLinuxHint(there(), "Nothing was downloaded.") + carry());
  if (system.platform === "linux" && system.gpuPresent !== undefined && !await system.gpuPresent()) {
    // This retry stays on the same machine. Keep its selections, never a start or idle-GPU approval.
    const here = online(() => nextStep(["deploy"], { name: "id", value: o.id }, {
      ...reporting(noSend), dir: o.dir, model: o.model, gpu: o.gpu, "expect-kit": o.expectKit, on: o.on,
      "background-warm": o.backgroundWarm || undefined, start: o.start || undefined, port: o.port, "resume-kit": o.resumeKit,
    }));
    const action = polling ? "repeat this status check." : o.start || o.backgroundWarm || !noSend
      ? "review this command. It needs fresh approval." : "run this command again.";
    throw new LocalGpuUnread("no_gpu", "The GPU could not be read on this computer.", "machine",
      `Nothing was downloaded. Run rightnow doctor to check the driver and device access. Once it reads the GPU, ${action}\n${nextLine(here, true)}`);
  }
  const log: { step: string; result: StepResult }[] = [];
  let kitDir = dir;
  // The choice made here goes with every line this deploy hands on, so it holds through each retry.
  // Build this after the pull. A slug-only request can learn its API workspace ID there.
  const repeat = (folder?: string, model?: string) => online(() => again(o.id, folder, model, o.gpu, noSend, o.backgroundWarm, o.expectKit));
  const retry = () => repeat(o.dir, o.model);
  const end = (state: DeployState, data: Record<string, unknown>, text: string, more: Partial<Result> = {}): Result => {
    // Verification can be replaced during a read or while preparing the previews.
    if (polling && attempt() !== o.resumeKit) throw replaced();
    return {
      command: "deploy",
      data: { state, run: o.id, kit_dir: kitDir, steps: log, ...data, ...(state === "ready" && forProject(o.id, kitDir)) },
      text: (key ? "A key for a server cannot send results. New measurements stay here (--no-send).\n" : "") +
        (data.verification_source === "saved" ? "Saved result. This call took no new measurements.\n" : "") + text,
      ...more,
    };
  };

  // 1. Pull unless the folder already opens to this run's kit. Keep the pull's access checks on refusal.
  // With --gpu the pull checks the signed list's GPU (kit_not_offered before anything is used), and, when the
  // sign-in may read the run, the GPU types the run made kits for. It answers at once when the
  // kit is already there, which is no step of its own. --start never
  // pulls into this run's home: it starts the kit that was verified, and asks RightNow nothing. A folder that is itself a
  // kit folder is never pulled into. Any other folder is: a download cut short resumes, and another run's kit home keeps
  // its own kit, with this run's pulled beside it.
  let pulled: Record<string, unknown> = {};
  const exact = existsSync(join(dir, MANIFEST_FILE));
  if (polling && !exact) throw new CliError("kit_not_found", "The requested kit folder is missing or is a kit home.", "not_found");
  const homeId = exact ? null : homeRun(dir);
  // The home's current kit can predate the offer. A selected download must
  // ask for the signed kit again. Start only examines the installed copy.
  const throughHome = homeId === o.id && ((o.gpu === undefined && o.expectKit === undefined) || o.start === true);
  if (exact || throughHome) {
    log.push({ step: "pull", result: "skipped" });
  } else {
    // A copied poll must not turn a named, missing home slot into a new download destination.
    if (!homeId && basename(dir).startsWith("kit-")) {
      const parent = readHome(dirname(dir), "lookup");
      if (parent?.run_id === o.id && (parent.current === basename(dir) || parent.previous === basename(dir))) {
        throw new CliError(o.start ? "start_refused" : "kit_not_found", "The selected kit folder is no longer available.",
          o.start ? "refused" : "not_found", "Nothing was downloaded or started. Check the current kit before continuing.");
      }
    }
    // An explicitly shared home already uses the signed list to identify the exact child.
    // Start may only check that installed copy, never fetch or repair a replacement.
    if (o.start && (!homeId || o.expectKit !== undefined)) throw new CliError("start_refused", "The reviewed kit folder is no longer available.", "refused",
      "Nothing was downloaded or started. Check the kit folder and review the deployment again.");
    try {
      pulled = record((await online(() => steps.pull(o.id, dir, o.io, o.gpu, noSend || o.start === true, o.start === true, o.expectKit))).data);
      if (o.expectKit !== undefined && (pulled.run_id !== o.id || pulled.kit_id !== o.expectKit ||
          typeof pulled.kit_dir !== "string" || !isAbsolute(pulled.kit_dir))) throw kitSelectionChanged(o.expectKit, pulled.kit_id);
      if (o.start && (pulled.already !== true || typeof pulled.kit_dir !== "string")) {
        throw new CliError("start_refused", "The installed kit could not be confirmed.", "refused",
          "Review the exact kit folder and model before starting.");
      }
    } catch (e) {
      if (o.start || key) throw e;
      throw online(() => payAgain(e, o.id, retry()));
    }
    // The home may change as soon as pull returns, even when home_current was null.
    if (typeof pulled.kit_dir === "string") kitDir = pulled.kit_dir;
    log.push({ step: "pull", result: pulled.already === true ? "skipped" : "done" });
  }

  // A direct folder skips pull. Check its signed identity and order before
  // either kind of kit can give model advice, including on a later recheck.
  const check = async (model?: string, expected = o.expectKit, io?: Io) => {
    const beforeModel = (report: Record<string, unknown>, looked = false) => {
      if (report.run_id !== o.id) {
        throw new CliError("kit_other_run", "That folder holds the kit of another run.", "refused",
          `Nothing was started. Confirm the original run ID, kit and model folders. Keep --dir on any approved retry.${noSend ? " Keep --no-send too." : ""}`,
          { data: { run: o.id, kit_dir: kitDir, kit_run: typeof report.run_id === "string" ? report.run_id : null } });
      }
      const folder = typeof report.kit_dir === "string" && isAbsolute(report.kit_dir) ? report.kit_dir : undefined;
      if (expected !== undefined && (report.kit_id !== expected || !folder ||
          (!throughHome && !sameCheckedFolder(kitDir, folder)))) throw kitSelectionChanged(expected, report.kit_id);
      if (o.start && pulled.kit_id !== undefined && (pulled.kit_id !== report.kit_id || pulled.kit_dir !== folder)) {
        throw new CliError("start_refused", "The installed kit changed during the check.", "refused",
          "Nothing was started. Review the exact kit folder and model.");
      }
      const name = record(report.order).gpu_name;
      if (o.gpu !== undefined && (typeof name !== "string" || !gpuNamed(name, o.gpu))) {
        throw new CliError("kit_not_offered", "This kit does not confirm the GPU type you asked for.", "refused",
          `Nothing was started. Check the GPU type with rightnow kit check ${shellQuote(kitDir)}.`);
      }
      // A part of the name can be a sister card's. The pull asked RightNow, or this computer's own GPU is the kit's. With neither, the name whole.
      const here = record(report.fits).gpu ?? record(report.this_machine).gpu;
      if (looked && o.gpu !== undefined && typeof name === "string" && pulled.kit_dir === undefined && here !== "true" && here !== "false" && !kitForGpu(name, o.gpu)) {
        throw new CliError("kit_not_offered", `The kit in this folder is for ${name}.`, "refused",
          `Nothing was started. ${o.gpu} can be another GPU, and the GPU here could not be held against the kit's. If the kit's GPU is the one you mean, run the same line without --gpu.`);
      }
      return folder;
    };
    const result = await steps.check(kitDir, model, io, { beforeModel, online });
    const report = record(result.data);
    return { result, report, folder: beforeModel(report, true) };
  };
  const { result: kitSaid, report: checked, folder: checkedDir } = await check(o.model, o.expectKit, o.io);
  log.push({ step: "check", result: "done" });
  if (checkedDir) kitDir = checkedDir;
  const program = checked.kit_kind === "step" && checked.program_fits !== undefined ? programKit() : null;
  if (program) {
    if (o.start || polling || o.backgroundWarm) throw program.noStart(checked, kitDir);
    // On a computer that cannot run it: the same way to its machine as for every kit.
    if (checked.runs_here === false) return stepDeploy(kitSaid, kitDir, "", model => repeat(checkedDir ?? o.dir, model), end);
    // The kit's own check can start only beside the copy of their program. At their own terminal they are asked for it here, as for every kit.
    const looked = checked.program_fits === "same" ? await lookHere(checked, steps, system.person?.(o.io) === true, kitDir, o.io) : null;
    if (looked === null) {
      const said = program.programDeploy(checked, kitDir, kitSaid.next?.[0]);
      return end(said.state, said.data, said.text, said.more);
    }
    log.push({ step: "verify", result: "done" });
    const first = record(looked.data);
    if (first.usable_here !== true) return end("not_verified", { ...first, state: "not_verified" }, looked.text ?? "", { exit: looked.exit, next: looked.next });
    const said = program.programDeploy((await check(o.model, String(checked.kit_id), o.io)).report, kitDir);
    // The look's own words hold the gain, and the lines for their program too.
    return end(said.state, said.state === "ready" ? { ...said.data, first_look: { verdict: first.verdict, ...record(first.here) } } : said.data, said.state === "ready" ? looked.text ?? said.text : said.text, said.more);
  }
  if (checked.kit_kind === "step") {
    if (o.start || polling || o.backgroundWarm) throw new CliError("start_refused", checked.serve === null ? "This kit has no server to start: your own program uses it." : "This kind of kit is started in your own terminal, with rightnow kit serve.", "refused",
      `Nothing was started. Run the same deploy without its start options for the ${checked.serve === null ? "lines that go into your program" : "line"}.`, { retry: false });
    const line = nextLine(repeat(checkedDir ?? o.dir, MODEL_ASK)), looked = await lookHere(checked, steps, system.person?.(o.io) === true, kitDir, o.io);
    const same = (model: string): Next => repeat(checkedDir ?? o.dir, model);
    if (looked === null) {
      const result = stepDeploy(kitSaid, kitDir, line, same, end), note = kitSaid.cardNote;
      if (!note) return result;
      // Some deploy answers build a shorter question and leave out the saved test.
      const data = record(result.data);
      const withNote = (words: unknown) => typeof words !== "string" ? note : words.includes(note) ? words : `${note}\n${words}`;
      return { ...result, data: { ...data, next_step: withNote(data.next_step) }, text: withNote(result.text) };
    }
    log.push({ step: "verify", result: "done" });
    const said = record(looked.data);
    if (said.usable_here !== true) return end("not_verified", { ...said, state: "not_verified" }, looked.text ?? "", { exit: looked.exit, next: looked.next });
    const { result: again, report: confirmed } = await check(String(checked.model_folder), String(checked.kit_id), o.io);
    if (confirmed.model_folder !== checked.model_folder) throw new CliError("verify_not_run", "The model folder changed during the check.", "not_found",
      "Check the selected folder before deploying again.");
    const ready = stepDeploy(again, kitDir, line, same, end);
    if (record(ready.data).state !== "ready" || !passedHere(String(confirmed.checked_here))) return ready;
    // The look's own words hold the gain. For a kit without a server they hold the lines for the person's program too.
    const text = checked.serve === null ? [looked.text] : [looked.text, ready.text];
    return { ...ready, data: { ...record(ready.data), first_look: { verdict: said.verdict, ...record(said.here) } }, text: text.join("\n") };
  }
  const checkedModel = typeof checked.model_folder === "string" && checked.model_folder ? checked.model_folder : null;
  // A private kit names no model, only its selection (kit check's data.private_model).
  const privateKit = typeof record(checked.private_model).alias === "string";
  const model = checkedDir && checkedModel && isAbsolute(checkedModel) ? checkedModel : o.model ?? checkedModel;
  const next = [checkedDir ? repeat(checkedDir, model ?? undefined) : retry()];
  const kitId = typeof checked.kit_id === "string" && ID.test(checked.kit_id) ? checked.kit_id : undefined;
  const replaced = () => new CliError("verify_not_run", "The original verification could not be confirmed.", "not_found",
    "Check the original kit and model folders before starting another verification.");
  // Keep the launch identity local. A copied poll carries only its digest and never starts another check.
  const attempt = (launched?: Record<string, unknown>) => {
    if (!kitId || !checkedDir || !checkedModel || !isAbsolute(checkedModel)) return;
    const child = steps.detached ? steps.detached(kitId) : checkedWorker(kitId, checkedDir);
    if (!child || child.kit_dir !== checkedDir || child.started_ms <= 0) return;
    if (launched && (launched.pid !== child.pid || launched.post !== child.post ||
        typeof launched.started_utc !== "string" || Date.parse(launched.started_utc) !== child.started_ms)) return;
    return createHash("sha256").update(JSON.stringify([o.id, kitId, checkedDir, checkedModel, o.gpu,
      child.pid, child.start, child.started_ms, child.post, child.by ?? child.consumed_by, ...(child.warm_ref ? [child.warm_ref] : [])])).digest("hex");
  };
  const prior = attempt();
  if (polling && (prior !== o.resumeKit || checkedDir !== dir || checkedModel !== o.model)) throw replaced();
  const resumeKit = polling ? kitId : undefined;
  const poll = (launched?: Record<string, unknown>) => {
    const ref = attempt(launched);
    if (!ref || !checkedDir || !checkedModel || (!launched && ref !== prior)) {
      if (launched) {
        throw new CliError("verify_not_run", "Verification may still be running. The original process could not be confirmed.", "not_found",
          "Do not repeat deploy. Check the original verification on this machine before deciding whether to measure again.",
          { data: { reason: "attempt_unconfirmed" } });
      }
      throw replaced();
    }
    return nextStep(["deploy"], { name: "id", value: o.id }, {
      dir: checkedDir, model: checkedModel, "resume-kit": ref, gpu: o.gpu, "expect-kit": o.expectKit, "no-send": true,
    });
  };
  // The line that starts the kit, as the person types it in their own terminal: the folder, the model and the GPU type
  // this call was given or found, so run as printed it starts the very kit that was verified. The folder is the kit's own
  // when the pull put it beside another kit (another run's home, or a home that names an older kit in use), so the start
  // opens it at once and asks RightNow nothing. Paths are whole: the person's shell may stand in another folder.
  // The reporting choice rides on it too: a start refused for want of a kept verify names a verify.
  const startDir = resolve(kitDir) !== dir ? resolve(kitDir) : o.dir !== undefined ? dir : undefined;
  const startLine = (model: string, port: number | string | undefined = o.port, local = noSend): string => nextLine(nextStep(["deploy"], { name: "id", value: o.id }, {
    ...(startDir !== undefined ? { dir: startDir } : {}), model, ...(o.gpu !== undefined ? { gpu: o.gpu } : {}), "expect-kit": o.expectKit, start: true, yes: true,
    ...(port !== undefined ? { port: String(port) } : {}), ...reporting(local),
  }));
  // In a terminal: the steps this call took, then what comes next. The next line a person reads is worked out here, for
  // them alone: data.next stays as it is.
  const m = marks();
  const told = (head: string[], nextText: string | null, verify: string | null = null, sends: boolean | null = null): string =>
    [...stepLines(log, pulled, checked, verify, sends), ...head, ...(nextText ? [`Next: ${nextText}`] : [])].join("\n");
  // A kit that can never run here ends the loop with exit 8: running the same line again changes nothing.
  const fitsHere = record(checked.fits);
  if (checked.runs_here === false) throw new CliError("kit_os", LINUX_ONLY, "machine", onLinuxHint(there(), "Nothing was started.") + carry(checkedDir));
  if (fitsHere.gpu === "false" || fitsHere.engine === "false") {
    throw online(() => doesNotFit(checked, fitsHere, { id: o.id, kitDir, same: nextLine(next[0]!, true), again: next[0]! }, { run: o.id, kit_dir: kitDir, steps: log }));
  }
  if (model === null) {
    // An agent can pass --model itself, so this is not a step only a person takes: the neutral mark, never the yellow one.
    // A person who typed --start --yes reads the same start line back, with the model's folder to fill in. No next: the
    // same line without --model would only come back here. data.input asks for the one value that is missing.
    const ask = o.start === true ? startLine(MODEL_ASK) : nextLine(repeat(checkedDir ?? o.dir, MODEL_ASK));
    const input = { name: "model", flag: "--model", value: "model_dir", line: ask };
    // A private kit names no model: the folder is the person's own copy of the files their order selected.
    const give = privateKit ? "Give the folder that holds exactly the files your order selected. RightNow never downloads a private model."
      : "Give the model's local folder. The CLI never downloads weights.";
    return end("needs_model", { input }, told([`${m.going} ${give}`], ask));
  }
  // The folder given or found is another snapshot of the model than the revision the kit pins: the kit's numbers do not
  // hold for those weights, so nothing is measured on them. Only a Hugging Face snapshot of another revision reads so.
  if (checked.model_matches === "false") {
    const pinned = typeof record(checked.model).revision === "string" ? (record(checked.model).revision as string) : null;
    throw new CliError("model_revision_differs", "That model folder holds another revision than the one the kit pins.", "usage",
      `Nothing was started or measured. Give the folder of revision ${pinned ?? "the kit pins (kit check names it)"} with --model: ${nextLine(repeat(checkedDir ?? o.dir, MODEL_ASK))}`,
      { data: { run: o.id, kit_dir: kitDir, model_dir: model, revision: pinned } });
  }
  // A private kit's folder that cannot match the files its order selected (kit check read its entries): nothing is
  // measured or started on it, whatever a saved check says, since the kit's own verify would refuse it.
  const selection = heldSelection(checked);
  if (selection) throw selectionDiffers({ run_id: o.id, kit_dir: kitDir, folder: model, problem: selection });

  // A verify measures a folder that lacks files of the kit's list for many minutes and then reads not comparable: nothing
  // starts on one. A kept verify that passed stands, so this is said only where no such verify is kept.
  const short = shortOf(checked.model_files);
  const filesStop = async (then?: string): Promise<CliError> => {
    const pins = record(checked.model);
    const named = typeof pins.repo === "string" ? { repo: pins.repo, revision: typeof pins.revision === "string" ? pins.revision : null } : null;
    return modelFilesMissing({ model: named, folder: model, files: short!, hf: await hfStart(process.env), then, data: { run: o.id, kit_dir: kitDir } });
  };
  // Where no engine was read, the lines that get the kit's (one of another build was refused above).
  const install = installOf(checked);
  const order = record(checked.order);
  const made = typeof order.engine === "string" && order.engine && typeof order.engine_version === "string" && order.engine_version
    ? { engine: order.engine, engine_version: order.engine_version } : null;

  // The exact child remains usable after another kit becomes current. A request through
  // the mutable home must still name the same child. Read the slot again after async work.
  const pairChange = async (action: "measure" | "start"): Promise<"home" | "model" | null> => {
    if (!checkedDir) return null;
    const name = basename(checkedDir);
    const selection = () => {
      const home = readHome(dirname(checkedDir), "lookup");
      if (throughHome && (home?.run_id !== o.id || home.current !== name)) return "home" as const;
      if (!home || home.run_id !== o.id) return null;
      const slot = home.current === name ? "current" : home.previous === name ? "previous" : null;
      if (!slot) return null;
      if (home.unreadable?.includes(slot)) return "model" as const;
      return (slot === "current" ? home.current_model_ref : home.previous_model_ref) ?? null;
    };
    const before = selection();
    if (!before || typeof before === "string") return before;
    const kit = await (steps.open ?? openKit)(checkedDir);
    const current = selection();
    if (typeof current === "string") return current;
    if (!current || current.selection !== before.selection || current.print !== before.print) return "model";
    const status = homeModelStatus(kit, model, current);
    return status === "different" || (action === "start" && status === "unconfirmed") ? "model" : null;
  };
  // 3 and 4. Read an existing verification before considering another measurement.
  let verified: Record<string, unknown>;
  let engineCheck: readonly string[] | undefined;
  try {
    const saved = await steps.verifyLast(kitDir, model, o.io, resumeKit);
    verified = record(saved.data);
    engineCheck = saved.engineCheck;
  } catch (e) {
    if (polling || e instanceof OtherKitHistory || !(e instanceof CliError) || e.code !== "verify_not_run") throw e;
    // --start starts the kit that was verified, and nothing else: with no verify kept for this model folder (none, one
    // of other weights, or one a CLI before 2.6.11 kept for a folder that is not the pinned snapshot) it warms nothing
    // and starts no verify. The line it names is this deploy without --start, which verifies this folder first.
    if (o.start === true) {
      const verify = repeat(checkedDir ?? o.dir, model);
      throw new CliError("start_refused", "No verify of this kit is kept for this model folder, so deploy starts nothing.", "refused",
        `Nothing was started or measured. Verify the kit on this model folder first: ${nextLine(verify)}. Then start it again.`,
        { next: [verify], data: { run: o.id, kit_dir: kitDir, model_dir: model, reason: typeof e.data?.reason === "string" ? e.data.reason : null } });
    }
    if (short) throw await filesStop();
    const beforeMeasure = async () => {
      const change = await pairChange("measure");
      if (change === "home") throw new CliError("kit_home_invalid", "The kit home changed since the check.", "refused",
        "No verification was started or sent. Check the current kit before continuing.");
      if (change) throw new CliError("verify_not_run", "This kit's selected model folder changed.", "not_found",
        "No verification was started or sent. Confirm the selected folder before starting a new verification.",
        { data: { reason: "other_model" } });
    };
    if (!kitId || !checkedDir || !checkedModel || !isAbsolute(checkedModel)) throw replaced();
    let launched: Result;
    let warmRef: string | undefined;
    await beforeMeasure();
    try {
      // A private kit warms nothing before its own verify passed on this folder: it is verified first, and warmed right
      // before its start (--start below), so its log reads pull, check, verify here. A public kit warms first, as before.
      if (!privateKit && checked.warm && o.backgroundWarm) {
        const kit = await (steps.open ?? openKit)(checkedDir);
        if (kit.dir !== checkedDir || kit.manifest.run_id !== o.id || kit.manifest.kit_id !== kitId) throw replaced();
        warmRef = deployWarmRef(kit, model, throughHome);
      } else if (!privateKit && checked.warm) {
        await steps.warm(kitDir, model, o.io, o.allowUnread);
        log.push({ step: "warm", result: "done" });
        await beforeMeasure();
      } else if (!privateKit) {
        log.push({ step: "warm", result: "skipped" });
      }
      launched = await steps.verifyStart(kitDir, model, o.io, o.allowUnread, !noSend, warmRef);
    } catch (e) {
      // Fewer free GPUs than the kit needs: the person's step (needs_free_gpu), with this same deploy line.
      const free = needsFreeGpu(e, { id: o.id, line: nextLine(next[0]!, true), next: next[0]! });
      throw noEngine(unreadAgain(free, next[0]!), made ? `${made.engine} ${made.engine_version}` : "the kit's engine", install);
    }
    const launch = record(launched.data);
    const wait = poll(launch);
    if (warmRef) log.push({ step: "warm", result: "started" });
    log.push({ step: "verify", result: "started" });
    const post = launch.post === true;
    const job = warmRef ? { ...checked, verify_limit_s: launch.limit_s } : checked;
    return end("verifying", { model_dir: model, verification_started_now: true, post, ...progress(null, job).data, ...install },
      told(made ? engineText(made, "unknown", install?.engine_install) : [], nextLine(wait), "started in the background", post), { next: [wait] });
  }
  if (verified.state === "running") {
    log.push({ step: "verify", result: "started" });
    const p = progress(verified, checked);
    const wait = poll();
    const post = verified.post_unrecorded !== true && typeof verified.post === "boolean" ? verified.post : null;
    return end("verifying", { model_dir: model, verification_started_now: false, post, ...p.data },
      told([], nextLine(wait), `still runs in the background${p.words ? `, ${p.words}` : ""}`, post), { next: [wait] });
  }
  log.push({ step: "verify", result: "done" });
  const kept = keptVerify(verified, fitsHere);
  const verdict = kept.program;
  const back = record((await steps.line("rollback", kitDir, model, o.io, resumeKit)).data);
  const rollbackLine = typeof back.line === "string" ? back.line : null;
  // Each verdict on its own: the kit's program on this machine, RightNow's on the numbers sent, and whether they were.
  const receiptLost = kept.posted && verified.receipt_saved === false;
  const uncertain = !kept.posted && verified.post_unconfirmed === true;
  const read = uncertain && !noSend && kept.why !== "copy_unconfirmed" ? online(() => readRun(o.id)) : undefined;
  const status = uncertain ? uncertainPost(verified.retry_after_s) : undefined;
  const notice = status ? [unconfirmedReport(read, status.retry_after_s)] : receiptLost ? [RECEIPT_LOST] : [];
  const verdicts = {
    ...status,
    verdict, server_verdict: kept.server, posted: kept.posted, ...(kept.reached ? { gain_reached: kept.reached } : {}), ...(receiptLost ? { receipt_saved: false } : {}),
    ...(verified.ran === null ? { verification_source: "saved" } : {}),
    ...(kept.why === "gpu_differs" && (kept.latest === "unknown" || kept.latest === "false") ? { verification_gpu: kept.latest } : {}),
  };
  // The kept verify could not compare, and the folder lacks files of the list: the files first, then a new verify.
  if (kept.why !== "copy_unconfirmed" && kept.program === "not_comparable" && short) {
    const verify = nextStep(["kit", "verify"], { name: "dir", value: resolve(kitDir) }, { model: MODEL_ASK, post: noSend || uncertain ? undefined : true, detach: true });
    throw await filesStop(`verify again with ${nextLine(verify, true)} and run this deploy again`);
  }
  // The model's folder whole: a folder given relative to this shell is the same folder to the engine, whose working
  // folder is the kit's, and to a person's shell that stands in another folder.
  const modelPath = isAbsolute(model) ? model : resolve(pathArg(model));
  // An older process is still stoppable when its home now selects a different kit.
  const inspectRunning = !kept.ok || o.start !== true;
  const direct = inspectRunning ? startedHere(dir, o.id, system) : null;
  const other = inspectRunning && checkedDir ? relatedStart(dir, checkedDir, modelPath, o.id, system) : null;
  const running = direct ?? other?.process ?? null;
  // Keep Stop bound to the requested record even if the checked child and its home disagree.
  const peer = other?.process;
  const conflict = direct && peer && (direct.instance !== peer.instance || direct.selection !== peer.selection || direct.port !== peer.port);
  const activePort = conflict ? null : running?.port ?? null;
  const stopDir = !direct && other ? other.dir : o.dir !== undefined ? dir : null;
  const stopIt = running && nextLine(stopLine(o.id, stopDir, running.instance));
  const recovery = running && stopIt ? { started: { pid: running.pid, port: activePort },
    lines: [{ name: "stop_kit", line: stopIt, theirs: false }] } : {};
  const runningNote = running && running.selection !== selectionOf(kitDir, modelPath)
    ? ["An earlier deployment is still running. It may use a different kit or model."] : [];
  if (!kept.ok) {
    // Stock would compete with a recorded process. Keep it running. Show only
    // the exact Stop for that start, never a bare rollback against its port.
    const stock = stopIt ? null : rollbackLine;
    // A verdict was measured, so the result stays ok (as no_gain does). Its exit, 3 (refused), ends a loop that runs the
    // same line again: the next call would read the same verdict. data.why is the closed reason, said in the first line.
    const missing = kept.missing.length > 0 ? { missing_loads: kept.missing } : {};
    const reason = kept.why === "report_mismatch" && engineCheck
      ? [`${m.failed} Nothing was started.`, ...engineCheck] : [notVerifiedLine(kept)];
    // The report on this machine says why and holds the numbers. Reading it measures nothing and starts nothing.
    // Offered for a check that ran and gave its verdict. Every other reason is about whose report this is, and a report
    // that may already have been sent is settled on the run first.
    const report = kept.why === "program" && !uncertain ? nextStep(["kit", "verify"], { name: "dir", value: checkedDir ?? kitDir }, { model: modelPath ?? undefined, last: true }) : undefined;
    const steps = [...(read ? [read] : []), ...(report ? [report] : [])];
    return end("not_verified", { model_dir: model, ...verdicts, why: kept.why, ...missing, rollback_line: stock, ...recovery },
      // The program's own note is quoted as it wrote it (masked and cleaned, kit/run.ts), never read as an instruction.
      told([...reason, ...notice, ...runningNote, ...rows([
        // Nothing was started, so there is nothing to roll back after a failed check. data.rollback_line keeps the line.
        ["Your server", "keeps running as it is"], ["Stop the existing process", stopIt], ["Roll back", report ? null : stock],
        ["Read its numbers", report ? nextLine(report) : null],
        ["A new check", report ? "needs your yes and idle GPUs. Deploy alone reads this one again" : null],
        ["Its note", kept.why === "program" && kept.note ? `"${kept.note}"` : null],
      ])], null), { exit: "refused", ...(steps.length ? { next: steps } : {}) });
  }

  const reportDir = checkedDir ?? resolve(kitDir);
  const reportModel = checkedModel && isAbsolute(checkedModel) ? checkedModel : modelPath;
  // A successful measurement is separate from whether it is safe to serve this selection.
  // kit verify can deliberately withhold its serve line even when the measured numbers stand.
  const matchesSelection = (v: Record<string, unknown>) =>
    v.serve_withheld == null && v.report_changed !== true && v.verified_here !== false &&
    (v.run_id === undefined || v.run_id === o.id) &&
    (v.kit_dir === undefined || v.kit_dir === reportDir) &&
    (v.model_folder == null || v.model_folder === reportModel) &&
    (v.verified_folder === undefined || v.verified_folder === reportModel) &&
    (!checkedDir || (v.run_id === o.id && v.kit_dir === reportDir && (v.verified_folder ?? v.model_folder) === reportModel));
  const review = () => lastVerifyNext(reportDir, reportModel);
  // Older saved replies may omit fits. An explicit later check cannot replace
  // a failure or supply missing evidence for an earlier check.
  const compatible = (v: Record<string, unknown>) =>
    v.fits === undefined || (record(v.fits).gpu === "true" && record(v.fits).engine === "true");
  const checkHere = () => nextStep(["kit", "check"], { name: "dir", value: reportDir }, { model: reportModel });
  // Name the required build only from the checked order. A missing reading
  // does not tell us that the engine is absent or needs to be installed.
  const engineRecovery = (fit: Record<string, unknown>, ...later: Record<string, unknown>[]) => {
    const builds = [fit.engine, ...later.filter(r => r.fits !== undefined).map(r => record(r.fits).engine)];
    if (builds.every(build => build === "true")) return null;
    const problem = builds.includes("false")
      ? "The installed engine differs from the kit's build."
      : "RightNow could not confirm the installed engine version.";
    return [problem, ...(made ? [`This kit needs ${made.engine} ${made.engine_version}.`] : []),
      "Run the check in the container or virtual environment that serves the model."];
  };
  // Rollback also reads the machine. A later successful Serve preview cannot erase that reading.
  const fitConfirmed = fitsHere.engine === "true" && compatible(verified) && compatible(back);
  const confirmed = matchesSelection(verified) && fitConfirmed;
  const serve = confirmed ? record((await steps.line("serve", kitDir, model, o.io, resumeKit)).data) : {};
  const samePreview = (serve.run_id === undefined || serve.run_id === o.id) &&
    (serve.kit_dir === undefined || serve.kit_dir === reportDir) &&
    (serve.env === undefined || record(serve.env).MODEL === reportModel) && serve.model_status == null;
  if (!confirmed || !compatible(serve) || !samePreview) {
    const engine = engineRecovery(fitsHere, verified, back, serve);
    const step = engine ? checkHere() : review();
    const reason = engine ? ["Nothing was started.", ...engine]
      : [!fitConfirmed || !compatible(serve)
        ? "The GPU could not be confirmed. Nothing was started."
        : "The saved check cannot confirm this kit and model folder. Nothing was started."];
    const hint = engine ? nextLine(step) : polling ? "Confirm the original checked kit and model folders."
      : `Review the saved check with ${nextLine(step, true)}`;
    return end("not_verified", { model_dir: modelPath, ...verdicts, why: "selection_changed", rollback_line: null, ...recovery },
      told([...reason, ...runningNote, ...(stopIt ? rows([["Stop the existing process", stopIt]]) : []), ...notice, hint], null),
      { exit: "refused", ...(quiet ? {} : { next: [step] }) });
  }

  // 5. Ready: the line that starts the kit beside the running server, the switch, and the way back. Nothing runs.
  const port = typeof serve.port === "number" ? serve.port : null;
  const health = typeof serve.health_url === "string" ? serve.health_url : null;
  const healthPath = typeof serve.health_path === "string" ? serve.health_path : health !== null ? pathOf(health) : null;
  const serveLine = typeof serve.line === "string" ? serve.line : null;
  // Both preview commands end at --run. Carry a changed port into the actual engine arguments,
  // including for stock after a switch. A managed start listens on loopback only.
  // A private kit's serve.sh takes only --port, and listens on 127.0.0.1 itself.
  const onPort = (line: string | null, at: number | null, managed = true) =>
    line === null || at === port ? line : `${line} -- ${managed && !privateKit ? "--host 127.0.0.1 " : ""}--port ${at ?? "FREE_PORT"}`;
  // The kit needs every GPU of this machine (kit check's machine_gpus): it can never serve beside what serves there, so
  // its lines read as a switch. The person stops anything that serves there (their step, never the CLI's), then starts
  // the kit, and Roll back starts stock. A GPU count kit check did not read keeps the lines beside.
  const needs = order.gpu_count;
  const swap = typeof checked.machine_gpus === "number" && typeof needs === "number" && needs >= checked.machine_gpus;
  // The home can switch between review and sharing. Name the checked child and its resolved model.
  // Only a matching saved report can suggest a send. Older or inconsistent results get a read-only review.
  const digest = verified.posted === false && verified.run_id === o.id && verified.kit_dir === reportDir
    && (verified.verified_folder ?? verified.model_folder) === reportModel && verified.serve_withheld == null
    && (verified.model_folder == null || verified.model_folder === reportModel)
    && typeof verified.sha256 === "string" ? verified.sha256 : undefined;
  const report = polling || kept.posted || key || uncertain ? null : lastVerifyNext(reportDir, reportModel, digest);
  // A local deploy offers no machine step that sends. A person can still read the line for later.
  const follow = read ?? (noSend && report?.arguments.post ? null : report);
  // Numbers leave only after a yes to that, so their send never stands among the steps to run now.
  const onward: Partial<Result> = !follow ? {} : carriesYes(follow) ? { ifYes: follow } : { next: [follow] };
  const sendWords = !report ? notice : !report.arguments.post
    ? [`The saved report could not be matched to this selection. Review it first with ${nextLine(report, true)}`]
    : [noSend ? `To send its numbers later: ${nextLine(report)}` : `Its numbers were not sent to the run. Send them: ${nextLine(report)}`];
  // A launch record identifies a process, not the listener. Never offer a second start.
  // In a switch stock takes the port and the GPUs the kit holds, so Roll back stops the kit
  // first, in the same line. Beside their server, the way back is that server: traffic back to it, then the kit is stopped.
  if (running && stopIt) {
    const on = activePort;
    if (on === null || running.selection !== selectionOf(kitDir, modelPath)) {
      const reason = conflict ? "The kit and home records disagree. Confirm the running process before moving traffic."
        : on === null ? "The running process has no confirmed port. Check where it is listening before moving traffic."
        : running.selection ? "The selected kit passed verification. A process from this run is still running, but it may be serving another kit or model."
        : "The selected kit and model passed verification. The running process has no record of which model it started. Check it before moving traffic.";
      return end("ready", { model_dir: model, ...verdicts, why: null, ...recovery,
        port: on, kit_port: port, serve_line: null, health_url: null, rollback_line: null, switch: swap }, [
        reason,
        ...rows([["Stop that process", stopIt]]), ...sendWords, "Nothing new was started.",
      ].join("\n"), onward);
    }
    const at = on === port ? health : healthPath !== null ? `http://127.0.0.1:${on}${healthPath}` : null;
    const rollBack = swap && rollbackLine !== null ? `${stopIt} && ${onPort(rollbackLine, on)}` : stopIt;
    return end("ready", { model_dir: model, ...verdicts, why: null, serve_line: onPort(serveLine, on), started: { pid: running.pid, port: on }, port: on, kit_port: port, health_url: at, rollback_line: rollBack, switch: swap, way_back: swap ? BACK.server : BACK.beside, lines: [
      { name: "move_traffic", line: null, theirs: true },
      { name: "stop_kit", line: stopIt, theirs: false },
      { name: "roll_back", line: rollBack, theirs: false },
    ] }, [
      `${marks().done} A process started by deploy is running (pid ${running.pid}). It recorded port ${on}. This check did not identify the service on that port.${kept.posted ? " Its numbers were sent to the run." : noSend && !uncertain ? " Nothing was sent." : ""}`,
      ...rows([
        ["", LOCAL_ONLY],
        ["Move traffic", `yours: confirm the kit and model at ${at ?? "the recorded port"},`],
        ["", "confirm any expected optimizations in this start's log, then"],
        ["", `point your traffic at port ${on}`],
        ["Stop the kit", stopIt],
        ["Roll back", rollBack],
        ...(swap && rollbackLine !== null
          ? [["", "run the whole line in Bash on the Linux kit host"],
             ["", `after the kit stops, it starts ${stockOf(checked)} here`],
             ["", "confirm stock is serving before moving traffic"]] as [string, string][]
          : swap ? [["", "this only stops the kit. Check how to start stock first"]] as [string, string][]
          : [["", "point your traffic back to your own server first"]] as [string, string][]),
      ]),
      ...sendWords,
      "Nothing new was started.",
    ].join("\n"), onward);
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
  const startBeside = startLine(modelPath, noFree ? FREE_PORT_ASK : freePort, noSend || uncertain);
  // A private kit with a warm step is warmed by its start, after its verify passed: the start line says so.
  const privateWarm = privateKit && checked.warm === true;
  if (o.start === true) {
    // Part 2, typed --start --yes in the person's own shell: everything is checked again right before the start. The kit
    // starts from its own folder (the one a kit home names in use). Its record stays in the folder deploy was given,
    // where --stop reads it, whatever kit a later update makes the home name. The check, the kept verify and the engine
    // all use the same model folder. A private kit is warmed here, after its verify passed and right before the start
    // (its warm step reads the folder's binding again), and its result carries the steps: pull, check, verify, warm.
    const started = await startKit({
      id: o.id, kitDir: resolveKitDir(kitDir), recordDir: dir, stopDir: o.dir !== undefined ? dir : null, model: modelPath, port: o.port ?? null, io: o.io,
      serveLine, kitPort: port, healthPath, startLine: startBeside, inPlace: swap, ...(privateKit ? { privateKit } : {}),
      ...await (steps.open ?? openKit)(resolveKitDir(kitDir)).then((k) => ({ readyS: k.uk.serve.ready_s, ops: k.uk.ops }), () => ({ readyS: null })),
      // The build the order names, said only once the kit reads on (a stock kit has no loader line to read on).
      ...(made ? { build: `${made.engine} ${made.engine_version}` } : {}),
      gpus: { need: typeof needs === "number" ? needs : 1, again: next[0]!, allowUnread: o.allowUnread === true, vendor: typeof order.gpu_vendor === "string" ? order.gpu_vendor : undefined },
      recheck: async () => {
        const refused = (engine: string[] | null = null) => {
          const step = engine ? checkHere() : review();
          const hint = engine ? ["Nothing was started.", ...engine, nextLine(step)].join("\n")
            : `Nothing was started. Review the saved check with ${nextLine(step, true)}`;
          return new CliError("start_refused", "The final check could not confirm the kit, model, GPU and engine build.", "refused",
            hint, quiet ? {} : { next: [step] });
        };
        const { report: again } = await check(modelPath, kitId).catch((e: unknown) => {
          if (!(e instanceof CliError) || !["kit_other_run", "kit_selection_changed", "kit_changed"].includes(e.code)) throw e;
          // A different kit cannot be reviewed through the folder we just lost.
          if (e.code !== "kit_changed") throw new CliError("start_refused", e.message, "refused", e.hint, { data: e.data });
          throw refused();
        });
        const fit = record(again.fits);
        // The kept verify of this very model folder: one of other weights, or none, is no verified verify.
        let now: Record<string, unknown> = {};
        try {
          now = record((await steps.verifyLast(kitDir, modelPath, o.io)).data);
        } catch (e) {
          if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
        }
        const latest = record(again.order);
        const sameOrder = made && ["engine", "engine_version", "gpu_vendor", "gpu_name", "gpu_count"]
          .every(key => latest[key] === order[key]);
        const sameModel = again.model_matches !== "false" &&
          (checked.model_matches !== "true" || again.model_matches === "true") &&
          ["repo", "revision"].every(key => record(again.model)[key] === record(checked.model)[key]);
        const sameKit = again.run_id === o.id && again.kit_id === checked.kit_id && again.optimized === checked.optimized && heldSelection(again) === null &&
          (!checkedDir || (again.kit_dir === checkedDir && again.model_folder === reportModel));
        if (!sameOrder || !sameModel || !sameKit || again.runs_here !== true ||
            fit.gpu !== "true" || fit.engine !== "true" || !compatible(now) ||
            now.run_id !== o.id || now.state === "running" || now.sha256 !== verified.sha256 || !keptVerify(now, fit).ok ||
            !matchesSelection(now) || await pairChange("start")) {
          throw refused(sameOrder && sameModel && sameKit ? engineRecovery(fit, now) : null);
        }
      },
      ...(privateKit ? {
        warm: async () => {
          if (checked.warm) await steps.warm(resolveKitDir(kitDir), modelPath, o.io, o.allowUnread);
          log.push({ step: "warm", result: checked.warm ? "done" : "skipped" });
        },
      } : {}),
    }, system);
    return privateKit ? { ...started, data: { ...started.data as Record<string, unknown>, steps: log } } : started;
  }
  // One port in every line: the start line, data.port (the port the person says yes to), the health address and where
  // traffic goes. data.kit_port keeps the kit's own. null when no free port was found: none is proposed.
  const effective = noFree ? null : freePort ?? port;
  const moved = effective !== port;
  const healthAt = !moved ? health : effective !== null && healthPath !== null ? `http://127.0.0.1:${effective}${healthPath}` : null;
  // Root on a host: --start starts nothing there, so the line given is the kit's walked serve line, in the person's own
  // terminal, with no --stop record: start_here, never start_beside. A moved port goes to the kit's serve program.
  const rootHost = system.isRoot() && !(system.inContainer?.() ?? false);
  const stockHere = onPort(rollbackLine, effective, !rootHost);
  const serveOnly = commandLine([selfBin(), "kit", "serve", resolveKitDir(kitDir), "--model", modelPath, "--run",
    ...(moved ? ["--", "--port", String(effective ?? FREE_PORT_ASK)] : [])]);
  // A private kit with a warm step, there: deploy warms nothing, so the person's own line warms it once, after its verify
  // passed, then starts it. Each step reads the folder's binding again, and a warm refused starts nothing.
  const serveHere = rootHost && privateWarm
    ? `${commandLine([selfBin(), "kit", "warm", resolveKitDir(kitDir), "--model", modelPath])} && ${serveOnly}` : serveOnly;
  const askRows: [string, string][] = noFree && port !== null
    ? [["", `port ${port} is taken here, and so is every port up to ${Math.min(port + PORT_SPAN, 65535)}:`], ["", "put a free port in place of FREE_PORT"]]
    : [];
  // The lines, by name: Start beside (the person runs it in their own terminal), Move traffic (theirs, never the CLI's)
  // and Roll back; as a switch, Stop serving (theirs) first and Start the kit. A row's second line has no key, so each
  // row stays within 80 columns: only a long folder in a line, or the health address, makes its own row run longer.
  const named = [
    ...(swap ? [{ name: "stop_serving", line: null, theirs: true }] : []),
    { name: rootHost ? "start_here" : swap ? "start_kit" : "start_beside", line: rootHost ? serveHere : startBeside, theirs: false },
    { name: "move_traffic", line: null, theirs: true },
    { name: "roll_back", line: stockHere, theirs: false },
  ];
  const portWords = effective !== null ? `port ${effective}` : noFree ? "the port you put in" : null;
  const takenWords = moved && effective !== null ? ` (port ${effective}: ${port} is taken here)` : "";
  return end("ready", { model_dir: model, ...verdicts, why: null, serve_line: onPort(serveLine, effective, !rootHost), port: effective, kit_port: port, health_url: healthAt, rollback_line: stockHere, switch: swap, way_back: swap ? BACK.server : BACK.beside, lines: named }, [
    `${marks().done} ${verified.ran === null ? "The saved check passed for this kit and model." : "Kit verified on this machine."}${kept.posted ? " Its numbers were sent to the run." : noSend && !uncertain ? " Nothing was sent." : ""}`,
    ...(kept.reached ? ["  " + reachedWords(kept.reached)] : []),
    ...rows([
      ...(swap && !rootHost ? [["", LOCAL_ONLY]] as [string, string][] : []),
      ...(swap ? [["Stop serving", "yours: the kit needs every GPU here, so first stop"], ["", "anything that serves on them"]] as [string, string][] : []),
      ...(rootHost
        ? [["Start here", serveHere], ["", "runs as root on this machine: it starts the kit in this terminal, with no"],
          ["", `check again, no --stop record, on ${!moved ? "the kit's own address and port" : effective !== null ? `port ${effective} (${port} is taken here)` : "the port you put in"}`]] as [string, string][]
        : swap
          ? [["Start the kit", startBeside], ["", "runs in your own terminal, once those GPUs are free"],
            ...(portHeld && port !== null ? [["", `and port ${port} is free too`]] : [])] as [string, string][]
          : [["Start beside", startBeside], ["", `runs in your own terminal, and it never stops your server${takenWords}`]] as [string, string][]),
      ...(privateWarm ? [["", "it warms the kit once, then starts it"]] as [string, string][] : []),
      ...askRows,
      ...(!swap && !rootHost ? [["", LOCAL_ONLY]] as [string, string][] : []),
      ["Move traffic", `yours: when ${healthAt ?? "it"} answers,`],
      ["", "confirm any expected optimizations in this start's log, then"],
      ["", `point your traffic at ${portWords ?? "the kit"}`],
      // The kit's own engine, as its order names it: never a fixed one.
      ["Roll back", stockHere],
      ["", `starts ${stockOf(checked)} in this terminal;`],
      ["", "it does not stop the kit: stop the kit first,"],
      ["", "then point your traffic back"],
    ]),
    ...sendWords,
    "Nothing was started.",
  ].join("\n"), onward);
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
  if (k.why === "copy_unconfirmed") return `${failed} The saved result names this kit ID but does not identify this copy. Nothing was started. Verify the intended folders on idle GPUs with permission.`;
  if (k.why === "priced_load_missing") {
    const n = k.missing;
    return `${failed} Verify did not ${k.unconfirmed ? "confirm" : "measure"} the load${n.length === 1 ? "" : "s"} the kit was priced on (${loadWords(n)} requests at once). Nothing was started.`;
  }
  if (k.why === "report_mismatch") return `${failed} This saved result does not match this kit. Run verify again on an idle GPU. Nothing was started.`;
  if (k.why === "server_differs") return `${failed} RightNow read the numbers sent as ${k.server?.replace(/_/g, " ")}, not verified. Nothing was started.`;
  if (k.why === "gpu_differs" && k.latest === "unknown") return `${failed} The GPU could not be read during verification. Run rightnow doctor on the machine with the GPUs. Nothing was started.`;
  if (k.why === "gpu_differs" && k.latest === "false") return `${failed} The GPU no longer matches this kit. Run rightnow kit check with this kit folder on the intended machine. Nothing was started.`;
  if (k.why === "gpu_differs") return `${failed} This machine's GPU is not read as the one the kit was made for, so its verify does not count here. Nothing was started.`;
  if (k.program === "not_comparable") return `${failed} The check could not compare the kit with stock fairly here, so it gave no verdict. Nothing was started.`;
  return `${failed} Verify did not pass on this machine: ${k.program?.replace(/_/g, " ") ?? "no verdict"}. Nothing was started.`;
}

// Neither help nor recovery can infer a verification or process from a run ID.
export function deployModeHint(has: (flag: string) => boolean): string | undefined {
  const local = has("no-send") ? " Keep --no-send." : has("post") ? " Keep --post." : "";
  if (has("resume-kit")) return "Use the returned status command. Keep the run ID, --resume-kit, --dir and --model unchanged." + local;
  if (has("stop") || has("stop-instance")) return "Use the --stop command printed for that launch. Keep the run ID and --stop-instance unchanged." + local;
  if (has("start") || has("yes")) return "Review the start command for this kit. Use --start only after you approve that launch." + local;
}

export const DEPLOY_ID = "For a first download, use the full run ID with a server key or the first 8 characters without one.";

export const DEPLOY_COMMAND: Command = {
  words: ["deploy"],
  summary: "Download and check a run's kit on this machine. Follow next for verification, then serving or use in your own code. For data.kit_kind step, run kit verify only with approval. A person here can also approve a first look in this terminal. This occupies the GPU for minutes. Older kits warm and verify in the background. Private kits verify first. It sends no measurement and no error report unless you add --post. Exit 8 means kit_os, no_gpu, kit_does_not_fit, needs_free_gpu or gpu_unread. Only the person frees GPUs. Exit 3 with data.state not_verified means verification did not pass. An older kit starts only with --start --yes in your own shell. It leaves your server running. If data.switch requires all GPUs, stop that server yourself first. RightNow does not host kits. --on rightnow is refused.",
  params: [
    { name: "id", type: "string", positional: true, required: true, description: DEPLOY_ID },
    { name: "dir", type: "string", description: "Where the kit lives (default ~/rightnow/RUN)." },
    { name: "model", type: "string", description: "The model's local folder (default: the one kit check finds). The CLI never downloads weights." },
    EXPECT_KIT_PARAM,
    { name: "resume-kit", type: "string", description: "Read the original verification with the returned reference and both absolute folders." },
    { name: "background-warm", type: "boolean", description: "Ask first. Warm and verify a public kit in the background, even after disconnect. Initial check only." },
    { name: "gpu", type: "string", description: "The GPU type whose kit to deploy, one kit per GPU type (default: the run's best fit)." },
    { name: "on", type: "string", enum: [...ON_WORDS], description: "here (this machine, the default). rightnow is refused: RightNow does not host kits." },
    { name: "start", type: "boolean", mcp: false, description: "Recheck and start on 127.0.0.1 and the kit's port. Use --yes in your own shell, never as root. If the kit needs all GPUs, stop your server first. Otherwise it can run alongside. Never stops your server." },
    { name: "yes", type: "boolean", mcp: false, description: "Confirm --start. Both flags are required." },
    { name: "port", type: "number", mcp: false, description: "With --start, use a free port from 1024 to 65535. Defaults to the kit's port." },
    { name: "post", type: "boolean", description: "Send new measurements to the run, or an error code for a refused kit or crashed check. Omit --no-send, --workspace and --workspace-id." },
    { name: "no-send", type: "boolean", description: "The default: measurements and error reports stay here. The kit can still download. A verification already running keeps its original reporting choice." },
    ...DOWNLOAD_WORKSPACE_PARAMS,
    { name: "stop-instance", type: "string", mcp: false, description: "With --stop, require the same launch that printed the Stop command." },
    { name: "stop", type: "boolean", mcp: false, description: "Stop only the local kit launched by deploy. Checks process ID, start time, session and boot. Exit 7 means still stopping after 30 seconds. Exit 3 means refusal or a changed launch record. Check the process before starting stock." },
    ALLOW_UNREAD_PARAM,
  ],
  booleans: ["start", "yes", "stop", "post", "no-send", "background-warm", ALLOW_UNREAD_PARAM.name],
  readOnly: false,
  changesMachine: true,
  run: downloadCommand(async (p: Parsed, io: Io): Promise<Result> => {
    only(p, ["dir", "model", "expect-kit", "resume-kit", "background-warm", "on", "gpu", "start", "yes", "stop", "stop-instance", "port", "post", "no-send", "workspace", "workspace-id", "expect-files", ALLOW_UNREAD_PARAM.name]);
    const typed = positional(p, 1, "run id");
    const hint = kitKeySet(process.env) ? KIT_RUN_SELECTION_HINT : deployModeHint(flag => p.flags.has(flag));
    requireRunSelection(typed, hint);
    // A printed line that goes on with one launch keeps the whole ID that it was printed with.
    const part = hint === undefined && isRunPart(typed);
    if (!part) requireRunId(typed, hint ?? "Find it with: rightnow runs --json");
    const gpu = str(p, "gpu")?.toLowerCase();
    if (gpu !== undefined && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it.", "With a sign-in, rightnow catalog lists each one.");
    const expectKit = str(p, "expect-kit");
    checkExpectedKit(expectKit);
    const id = part ? await (await import("../remote.ts")).wholeRunId(typed, io, true) : typed;
    checkRunFiles(id, observedSettings(id), undefined);
    const asked = deploy({ id, expectKit, backgroundWarm: bool(p, "background-warm"), dir: str(p, "dir"), model: str(p, "model"), resumeKit: str(p, "resume-kit"), on: str(p, "on"), ...(gpu !== undefined ? { gpu } : {}), io,
      start: bool(p, "start"), yes: bool(p, "yes"), stop: bool(p, "stop"), stopInstance: str(p, "stop-instance"), port: num(p, "port", 1024, 65535), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), post: bool(p, "post"), noSend: bool(p, "no-send") });
    // A run without a kit has none on another machine either. A kit that the line names is there, so nothing is read for it.
    return asked.catch(async (e: unknown) => {
      if (!(e instanceof CliError) || (e.code !== "kit_os" && e.code !== "no_gpu" && e.code !== "gpu_unread") || bool(p, "stop") || p.flags.has("resume-kit") || p.flags.has("expect-kit")) throw e;
      throw await (await import("../remote.ts")).noKitAnywhere(e, id, io);
    });
  }, 1),
};
