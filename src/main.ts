#!/usr/bin/env bun
import "./core/first-act.ts";
import { isMainThread } from "node:worker_threads";
import { refreshesSettled, signInHere } from "./auth/session.ts";
import { withOneUser, withProfilePathChecks } from "./auth/store.ts";
import { allHelp, COMMANDS, commandHelp, environmentHelp, faultLog, find, focusedHelp, groupInOrder, groupOf, groupResult, firstAnswer, MCP_HELP, mcpData, offerStands, programDoor, programPlaces, selectedHelp, shellVersion, shortHelp, topHelp, versionData, withUsage } from "./commands.ts";
import { jsonByItself } from "./core/agent.ts";
import { afterSetup } from "./completion.ts";
import { homeHere } from "./home.ts";
import { INTERACTIVE, withScreens } from "./interactive.ts";
import { namesRecord } from "./models/road.ts";
import { THEIR_PROGRAM } from "./opening.ts";
import { forPerson } from "./person-order.ts";
import { applyProfile, editorTerminal, personalTerminal, personHere, screensHere } from "./profiles/profiles.ts";
import { loadProfile } from "./profiles/store.ts";
import { checkResumeTerminal } from "./profiles/run-resume.ts";
import { withProfile, type ProfileContext } from "./profiles/context.ts";
import { runWithProfile } from "./profiles/invoke.ts";
import { asked, beforeEnd, bool, flagShown, near, only, parse, RepeatedFlag, wordShown, wordsPast, type Parsed, type ShortForms } from "./core/args.ts";
import { namesYours, otherWord, type OtherWord } from "./other-words.ts";
import { CliError, describeUnexpected, EXIT, isRunMismatch, usage } from "./core/errors.ts";
import { forOrder, lostStart } from "./core/human.ts";
import { withSide } from "./core/whose-side.ts";
import { emit, emitError, event, helpExample, humanWaitLine, LEFT, mcpEntry, nextLine, nextStep, onPersonsScreen, ownLine, personsScreen, processIo, shownOn, type Io, type McpMode, type Result } from "./core/output.ts";
import { marks, quietly } from "./core/style.ts";
import { saysWhenSlow } from "./core/slow.ts";
import { saysWhileWaiting } from "./core/agent-wait.ts";
import { DETACHED_ENV } from "./kit/local.ts";
import { startsHeld, startWords } from "./kit/step-job.ts";
import { noteError } from "./last-errors.ts";
import { beginRenewal, besideRenewal, installedCopy, renewal } from "./renew.ts";
import { newestHint } from "./newer.ts";
import { ID } from "./kit/manifest.ts";
import { settleNetwork } from "./core/network-env.ts";
import { heldToNpm } from "./core/npm-program.ts";
import { closeOwnConsole, deafWindow, throughCmd } from "./core/own-console.ts";
import { readRunOnly, runOnlyEntry, RUN_ONLY_PARAMS, type RunOnly } from "./core/run-only.ts";
import { reportsSettled } from "./kit/report.ts";
import { VERSION } from "./core/version.ts";
import { oldStartNote } from "./setup/all.ts";
import { stoppedBeforeStart } from "./start-return.ts";
import { readerGone } from "./core/stderr.ts";
import { afterDocument, appendDocument, waitForOutput, writeDocument, writeLogPage } from "./core/stdout.ts";

/** `rightnow mcp --help` and `rightnow help mcp`: the same Usage, Options and Example shape as every command's help. --json keeps its own document. */
function mcpHelp(mcpMode: McpMode = "full", whole = false): Result {
  return { command: "mcp", data: mcpData(mcpMode, whole), text: (whole ? commandHelp : shortHelp)(MCP_HELP, undefined, { mcpMode }) };
}

/**
 * Help for `rightnow help <words>`: the first screen, everything (all), one command, mcp, or the commands under `kit` or `trace`.
 * null when the words name none. With --all nothing is left out: every option of the command in full, and of the very form of
 * it that the flags name (`rightnow help check --dry-run --all`).
 */
function helpOf(words: readonly string[], head: readonly string[] = [], whole?: Parsed): Result | null {
  if (words.length === 0 || (words.length === 1 && words[0] === "help")) return whole ? allHelp() : topHelp();
  if (words.length === 1 && words[0] === "all") return allHelp();
  if (words.length === 1 && words[0] === "mcp") return mcpHelp((["run-only", "plan-only", "read-only", "version-only"] as const).find(mode => whole?.flags.has(mode)), !!whole);
  if (words.length === 1 && words[0] === "environment") return environmentHelp();
  const hit = find(words);
  if (hit && hit.used === words.length) return focusedHelp(hit.cmd, whole && selectedHelp(hit.cmd, head, { ...whole, words: [...words] }), !!whole);
  return words.length === 1 && groupOf(words[0]!).length ? groupResult(words[0]!, !!whole) : null;
}

const localExample = (example: string) => helpExample(example, process.stderr.isTTY === true);
const localHelp = (name: string) => "Try: " + localExample("rightnow " + name + " --help");

// A mistyped command, duplicate flag or extra word must never turn a local
// plan into an online check or a server with a wider tool list. Never use
// caller values in a suggestion, including words after the option terminator.
function planningHelp(name: string, head: readonly string[], error: CliError): CliError {
  if (error.code !== "usage") return error;
  const has = (flag: string) => head.some(a => a === flag || a.startsWith(flag + "="));
  if (name === "mcp" && (has("--run-only") ||
      (!has("--plan-only") && !has("--version-only") && !has("--read-only") && RUN_ONLY_PARAMS.some(p => has("--" + p.name))))) {
    return usage("Keep one run ID, its original workspace and checks. Use --run-only without another mode.", "Try: rightnow mcp --run-only --help");
  }
  if (name === "mcp" && ["--version-only", "--plan-only", "--read-only", "--all"].filter(has).length > 1) {
    return usage(error.message, "Use only one of them. Choose --version-only for a connection test, --plan-only for a local preview, --read-only for the tools that read or --all for every tool.");
  }
  const selected = name === "check" && has("--dry-run") ? "check --dry-run"
    : name === "guide" && asked(head, "plan") ? "guide --plan"
    : name === "mcp" && has("--plan-only") ? "mcp --plan-only"
    : name === "mcp" && has("--read-only") ? "mcp --read-only"
    : name === "mcp" && has("--version-only") ? "mcp --version-only" : undefined;
  if (!selected) return error;
  return Object.assign(new CliError("usage", error.message, "usage", `Try: rightnow ${selected} --help`, { data: error.data }),
    { person: localHelp(selected) });
}

/** The one command under a group's word that ends in this word: warm is kit warm. */
function underGroup(word: string): OtherWord | undefined {
  const under = COMMANDS.filter(c => c.words.length === 2 && c.words[1] === word);
  const name = under.length === 1 ? under[0]!.words.join(" ") : undefined;
  return name === undefined ? undefined : { person: personsScreen() ? `Did you mean:\n  ${ownLine(...name.split(" "))}` : `Did you mean: rightnow ${name}`, command: name };
}

/** A mistyped lookup never repeats the ID or drops the original workspace. */
function singleRunHelp(): CliError {
  const hint = "Try: rightnow run --help";
  return Object.assign(new CliError("usage", "Use the original run ID and workspace to resume one run.", "usage",
    hint, { data: { did_you_mean: "run" } }), { person: localHelp("run") });
}

/** What a wrong word was typed with decides where its command would read. The step to run would lose that, so there is none. */
const scoped = (options: readonly string[]): boolean => options.some(a => /^--(?:workspace|workspace-id|profile)(?:=|$)/.test(a));

/**
 * Words that name no command. Under `kit` or `trace` the hint lists that word's commands. That hint is the agent's, under
 * --json. A person reads one short line instead, the error's own `person` member (core/output.ts personHint prints it,
 * errorBody never does): the command a known other name stands for (other-words.ts), else the nearest command when one is
 * close, else the group's words and where its help is. The command meant, when there is one, is the agent's too: first
 * in the hint, and as error.data.did_you_mean, command words only. `own`: a person sits at their own terminal (personHere).
 */
function notACommand(words: readonly string[], own: boolean, helpRequest = false, options: readonly string[] = []): CliError {
  const [head, second] = words;
  if ((head === "status" || head === "runs") && second && ID.test(second)) return singleRunHelp();
  if (helpRequest) {
    // An extra argument does not make a known command a typo. Never echo the extra words.
    const name = find(words)?.cmd.words.join(" ") ?? (head === "mcp" || head === "help" ? head : undefined);
    if (name) {
      const hint = `Try: rightnow ${name} --help`;
      return Object.assign(usage("Help takes only the command name.", hint), { person: localHelp(name) });
    }
  }
  const group = groupOf(head ?? "");
  // The command meant, as the agent reads it: first in the hint, and as error.data.did_you_mean.
  const meant = (command: string | undefined, hint: string, message: string, person: string, next?: OtherWord["next"]): CliError =>
    Object.assign(
      command === undefined ? usage(message, hint) : new CliError("usage", message, "usage",
        helpRequest ? `Try: rightnow ${command} --help` : `Did you mean \`rightnow ${command}\`? ${hint}`, { data: { did_you_mean: command } }),
      { person: helpRequest && command ? localHelp(command) : person, ...(next && !helpRequest ? { next } : {}) },
    );
  if (group.length === 0) {
    const other = otherWord(head ?? "", second, own, localExample) ?? underGroup(head ?? "");
    const heads = [...new Set([...COMMANDS.map((c) => c.words[0]!), "mcp", "help"])];
    const close = near(head ?? "", heads);
    // A command reaches here only through `rightnow help` (help run extra): it points at its own help, never at itself.
    const guess = close === undefined || close === "help" || close === head ? undefined : close;
    // Two letters that changed places are the likelier slip, so a person is offered that name first.
    const likely = personsScreen() ? near(head ?? "", heads, true) : close;
    const person = other?.person ?? (likely === undefined || likely === "help" ? "Try: rightnow --help" : likely === head ? `Try: rightnow ${likely} --help`
      : personsScreen() ? `Did you mean:\n  ${ownLine(likely)}` : `Did you mean: rightnow ${likely}`);
    // The word is quoted back only when it reads as one (args.ts wordShown): a key pasted there never is.
    const shown = wordShown(head ?? "");
    const command = other === undefined ? guess : other.command;
    return planningHelp(command ?? "", options, meant(command, other?.hint ?? "Run `rightnow --help` for the list.", shown === null ? "A word given is not a rightnow command." : `"${shown}" is not a rightnow command.`, person, scoped(options) ? undefined : other?.next));
  }
  const list = group.map((c) => `rightnow ${c.words.join(" ")}`).join(", ");
  const subs = groupInOrder(head!).map((c) => c.words.slice(1).join(" "));
  const close = second === undefined ? undefined : near(second, subs);
  const shown = second === undefined || head === "profile" ? null : wordShown(second);
  const kits = head === "kit" && (second === "list" || second === "ls") ? otherWord("kits", undefined, own, localExample) : undefined;
  if (kits) return meant(kits.command, kits.hint ?? "Run `rightnow runs`.", `"${shown}" is not a kit command.`, kits.person, scoped(options) ? undefined : kits.next);
  const person = close ? `Did you mean: rightnow ${head} ${close}` : `Commands: ${subs.join(", ")}\n${localHelp(head!)}`;
  return meant(close === undefined ? undefined : `${head} ${close}`, `The ${head} commands: ${list}. Help on one: ${list.split(", ")[0]} --help`,
    second === undefined ? `rightnow ${head} needs one more word.` : shown === null ? `A word given is not a ${head} command.` : `"${shown}" is not a ${head} command.`, person);
}

/**
 * The words after `--` given to a command that hands none on: refused, never read and never quoted back. Only kit serve
 * and kit rollback hand them to the engine (Command.engineArgs), so `stop RUN -- --help` stops nothing and shows no help,
 * and a guard after it (--workspace, --timeout, --dry-run) is never dropped in silence. A command's own refusal has no
 * hint here: withUsage gives it that command's line.
 */
function nothingAfterEnd(name: string, hint?: string): CliError {
  return usage(`${name} reads nothing after --.`, hint);
}

const GLOBAL_FLAGS = ["json", "human", "help", "quiet"] as const;
const OWN_FLAGS = [...GLOBAL_FLAGS, "version"] as const;

/** Consume terminal options only after parsing so a missing value stays missing. */
function shellArgs(argv: readonly string[], flags: readonly string[], short?: ShortForms): Parsed {
  const p = parse(argv, new Set([...GLOBAL_FLAGS, ...flags]), short);
  for (const name of ["json", "human", "quiet"]) {
    bool(p, name);
    p.flags.delete(name);
  }
  return p;
}

/** Every flag that takes no value in some command, including the stdio server. */
const MCP_FLAGS = MCP_HELP.params.filter(p => p.type === "boolean").map(p => p.name);
const anyBoolean = (): ReadonlySet<string> => new Set([...OWN_FLAGS, ...MCP_FLAGS, ...COMMANDS.flatMap((c) => c.booleans ?? [])]);

/**
 * The command a line names, wherever its flags stand: each command reads the line as its own parser does (its booleans
 * take no value, every other flag takes the word after it), so `--gpu b200 check MODEL` is check with --gpu b200. The
 * longest command wins, as find() picks it. Only the words before `--` are read.
 */
function commandOf(head: readonly string[]): ReturnType<typeof find> {
  let best: ReturnType<typeof find> = null;
  for (const cmd of COMMANDS) {
    const words = wordsPast(head, new Set([...GLOBAL_FLAGS, ...(cmd.booleans ?? [])]));
    if (cmd.words.every((w, i) => words[i] === w) && (!best || cmd.words.length > best.used)) best = { cmd, used: cmd.words.length };
  }
  return best;
}

/**
 * A line about the road of a person's own program waits for RightNow's word on it, and is then read as that word says (own/program-door.ts).
 * No other line does. rightnow connect asks by itself, so a computer that is lent for such a program goes on without that word.
 * A line with --made-from is about a model in a folder. It reads the same list itself, and only once its settings are right.
 */
async function hearsOfPrograms(head: readonly string[]): Promise<void> {
  const door = programDoor(), words = wordsPast(head, anyBoolean()), helps = words[0] === "help" || asked(head, "help") || head.includes("-h");
  const [first = "", second] = words[0] === "help" ? words.slice(1) : words;
  const has = (flag: string) => head.some(w => w === flag || w.startsWith(flag + "="));
  const named = has("--program") && (first === "check" || (first === "connect" && helps));
  if (door && (first === "program" || named || (namesYours(first, second) && !has("--made-from")))) programPlaces(await door.programSays(process.env) !== "none");
}

/**
 * A reader that goes away early (rightnow logs RUN --follow | head -1) ends the CLI quietly, with exit 0 and nothing
 * printed, as a closed pipe ends any Unix tool. Bun reports the failed write as an error event on stdout, which with no
 * listener prints a stack trace and exits 1. Any other error on stdout is thrown as before. A token refresh under way is
 * let finish first, the way the process always ends (settled).
 */
function closedPipe(e: NodeJS.ErrnoException): void {
  if (readerGone()) return;
  if (e?.code !== "EPIPE") throw e;
  void settled().then(() => process.exit(EXIT.ok));
}

/**
 * What the CLI waits for before it exits: a token refresh a kit report started (reportsSettled), and any refresh under
 * way in this process, bounded (refreshesSettled). A call may stop waiting on a refresh (a wait whose time ran out
 * while the server answered it), but RightNow rotated the token as it answered: an exit before the new pair is saved
 * would leave the spent one saved, and the next command signed out.
 */
function settled(): Promise<unknown> {
  return Promise.all([reportsSettled(), refreshesSettled()]);
}

// Group help is chosen before a command parser runs. Match the true forms accepted by bool().
const wantsGroupHelp = (head: readonly string[]) =>
  head.some(a => a === "-h" || a === "--help" || a === "--help=true" || a === "--help=1");

/**
 * A group of one command typed with no second word runs that command: `rightnow setup` is `rightnow setup agent`. The
 * words are read as that command's parser reads them, so a flag's value (setup --workspace acme) is no second word.
 * `rightnow setup --help` still shows the group's help. null when the group has another size or a second word was typed.
 */
function soleMember(head: readonly string[], first: string): ReturnType<typeof find> {
  const group = groupOf(first);
  if (group.length !== 1 || wantsGroupHelp(head)) return null;
  const cmd = group[0]!;
  const words = wordsPast(head, new Set([...GLOBAL_FLAGS, ...(cmd.booleans ?? [])]));
  return words.length === 1 && words[0] === first ? { cmd, used: 1 } : null;
}

/** Ctrl-C during a follow, wait, benchmark or trace read exits 130, as in a POSIX shell. */
export const STOPPED_EXIT = EXIT.stopped;

/** Where a Ctrl-C comes from and how the CLI ends at once: the process itself, or a test's stand-in. */
export interface Interrupts {
  on(signal: "SIGINT" | "SIGTERM", press: () => void): unknown;
  off(signal: "SIGINT" | "SIGTERM", press: () => void): unknown;
  exit(code: number): void;
}

// Only the executable owns stdout. Embedded calls and the MCP transport keep their own writers.
let redirectedOutput: ReturnType<typeof writeDocument> | undefined;
let drain: { signal: AbortSignal; keepDelivered: boolean } | undefined;
let finishing = false;
function finish(code: number): void {
  if (!redirectedOutput) process.exit(code);
  // A forced exit and the command unwinding can both reach here. Use one deadline.
  if (finishing) return;
  finishing = true;
  // The standalone process exits here. Removing its handler first leaves a window
  // where a late interrupt can replace the status of an already delivered reply.
  void afterDocument(code, redirectedOutput, undefined, drain?.signal, drain?.keepDelivered).then(status => process.exit(status));
}

const PROCESS_INTERRUPTS: Interrupts = {
  on: (signal, press) => process.on(signal, press),
  off: (signal, press) => process.off(signal, press),
  exit: finish,
};

function stopBenchmark(io: Io): number {
  return emitError(io, "bench", new CliError("call_cancelled", "Stopped the local benchmark.", "stopped",
    "No new result was saved. The engine may still finish requests it received. Run the benchmark again only with permission."));
}

function stopTraceRead(io: Io, command: string): number {
  return emitError(io, command, new CliError("call_cancelled", "Stopped reading the trace inputs.", "stopped",
    "No new trace was saved. Ask before starting another read."));
}

/**
 * Ctrl-C while `run --watch`, `run --wait`, `logs --follow` or `optimize` runs: the first press stops following
 * (or waiting), never the run, and the command prints how to come back, under --json as its one document. A run is
 * stopped on its run page (`rightnow stop` prints it), never by a Ctrl-C. A second press ends the CLI at
 * once. Both exit 130, never 0, so `rightnow run RUN --watch && rightnow kit pull RUN` does not pull. Only these get a
 * handler along with delayed kit status, bench, trace import, trace metrics, update and kit verify. Update and verify must finish child
 * cleanup or record an already launched worker before exiting, even after a second press.
 * Other kit steps and trace record keep their own
 * (they pass the stop to the engine's process group, or hold it until a file is written). null for any other command.
 * While `io.holds` stands programs of ours work on this computer inside `optimize`, and no press and no signal exits.
 */
export function ctrlC(io: Io, words: readonly string[], flags: ReadonlyMap<string, unknown>, sig: Interrupts = PROCESS_INTERRUPTS) {
  const order = words.length === 1 && words[0] === "optimize";
  const follows = words.length === 1 && ((words[0] === "run" && (flags.has("watch") || flags.has("wait"))) ||
    (words[0] === "logs" && (flags.has("follow") || flags.has("poll-after"))));
  const kitStatusWait = words.length === 2 && words[0] === "kit" && words[1] === "status" && flags.has("poll-after");
  const bench = words.length === 1 && words[0] === "bench";
  const program = THEIR_PROGRAM && words[0] === "program";
  const kitOperation = (words.length === 1 && words[0] === "update") ||
    (words.length === 2 && words[0] === "kit" && words[1] === "verify" && process.env[DETACHED_ENV] !== "1");
  const traceRead = words[0] === "trace" && (words[1] === "metrics" || words[1] === "import");
  // The first press stops the download, says how to go on and lets the folder's locks go. The second leaves at once.
  const pull = words.length === 2 && words[0] === "kit" && words[1] === "pull";
  if (!order && !follows && !kitStatusWait && !bench && !traceRead && !kitOperation && !pull && !program) return null;
  const stop = new AbortController();
  io.signal = stop.signal;
  if (order) io.order = flags.get("start-only") === true ? "registering" : flags.has("start-sha256") ? "checking" : "preparing";
  let forced = false;
  let writing: AbortController | undefined;
  const leave = (): void => {
    if (writing) return writing.abort();
    // What works on this computer is ended first, and a run that somebody paid for stands: nobody pressed anything.
    if (program || io.holds !== undefined) return stop.abort(LEFT);
    if (forced) return;
    forced = true;
    stop.abort();
    if (order) emit(io, stoppedHere("optimize", null, io.order, io, flags));
    if (bench) stopBenchmark(io);
    if (traceRead) stopTraceRead(io, words.join(" "));
    sig.exit(STOPPED_EXIT);
  };
  const press = (): void => {
    // runStep stops the entire foreground group and discards a partial result.
    // Never force an exit that could strand that group or interrupt a home swap.
    // One press ends no paid run that works on this computer: the first one only says so.
    if (io.holds !== undefined && !writing && io.counts?.() === false) return;
    if ((kitOperation || io.holds !== undefined) && !writing) return stop.abort();
    if (writing || stop.signal.aborted) return leave();
    stop.abort();
    if (order && io.order === "submitting") {
      const message = "Waiting for RightNow's answer. Press again to leave. A run may have been recorded.";
      if (io.json) event(io, { event: "order_reply_pending", message });
      else io.err(message);
    }
  };
  if (order || program) sig.on("SIGTERM", leave);
  sig.on("SIGINT", press);
  return {
    keepDelivered: kitOperation,
    stopped: () => stop.signal.aborted, forced: () => forced,
    // After a reply is selected, only the time left to deliver it can change.
    drain: () => (writing ??= new AbortController()).signal,
    off() {
      sig.off("SIGINT", press);
      if (order || program) sig.off("SIGTERM", leave);
    },
  };
}

/**
 * The validated read owns its continuation. Before validation there is no safe command to replay.
 * Only a cancellation known to precede sending can rule out submission.
 */
export function stoppedHere(command: string, e: unknown, order?: Io["order"], io?: Pick<Io, "entry" | "json">,
  flags: ReadonlyMap<string, unknown> = new Map()): Result {
  const m = marks();
  if (command === "kit pull" && e instanceof CliError && e.code === "kit_pull_stopped") {
    const said = [e.message, e.hint].filter(Boolean).join(" ");
    return { command, exit: "stopped", data: { stopped: true }, exitMeans: said, text: `${m.going} ${said}` };
  }
  if (command === "kit status") {
    return { command, exit: "stopped", data: { stopped: true },
      text: `${m.going} Only the status read stopped. No verification or service was stopped.` };
  }
  if (command === "optimize") {
    if (order === "registering") return stoppedBeforeStart();
    if (typeof order === "object") {
      const id = order.id;
      const state = order.state;
      const detail = state ? " Last state: " + state.replaceAll("_", " ") + "." : "";
      const next = nextStep(["run"], { name: "id", value: id }, { "status-only": true, ...order.scope });
      return { command, exit: "stopped", data: { stopped: true, id, ...(state ? { run_state: state } : {}), review_required: true },
        text: `Run ${id} was recorded.${detail} Stopped waiting. Do not submit again.\n${humanWaitLine(nextLine(next, true), io)}`, next: [next] };
    }
    if (order === "rate_limited") {
      return { command, exit: "stopped", data: { stopped: true, asked: false },
        text: `${m.going} Stopped waiting after a rate limit. RightNow did not accept this request.` };
    }
    const unsent = order === "preparing" || (order === undefined && e instanceof CliError && e.code === "call_cancelled");
    const lost = lostStart(Object.fromEntries(flags));
    const said = unsent ? "Stopped waiting. No order was submitted." : `Stopped waiting.\n${lost.person}`;
    return { command, exit: "stopped", data: { stopped: true, ...(unsent ? { asked: false } : { started: null, start_unconfirmed: true, next_step: lost.hint }) }, text: `${m.going} ${said}` };
  }
  return { command, exit: "stopped", data: { stopped: true }, text: `${m.going} Stopped. No stop request was sent.` };
}

/**
 * What `rightnow mcp` says on stderr when a person types it in a terminal: it waits for a host, and how to stop it. A
 * host starts it on pipes and never sees these lines, and stdout stays the protocol's.
 */
export function mcpTerminalLines(isTTY: boolean, mode: McpMode = "full"): string[] {
  if (!isTTY) return [];
  return [
    mode === "version-only" ? "Only rightnow_version is available. Keep --version-only."
      : mode === "plan-only" ? "Local plan only. Keep --plan-only. No settings are sent to RightNow."
      : mode === "read-only" ? "Only the tools that read are available. Keep --read-only."
      : mode === "run-only" ? "One run only. The agent can read its status using the existing sign-in."
      : "Waiting for a coding agent on stdin and stdout.",
    "Ctrl-C stops it.",
    "To print the entry, add --config to the command you just ran.",
  ];
}

/** `rightnow mcp` as the server (no --config, no --help): it keeps its own handler, and a client that stops reading never ends it. */
const mcpServer = (head: readonly string[]): boolean =>
  wordsPast(head, anyBoolean())[0] === "mcp" && !head.some((a) => a === "--config" || a.startsWith("--config=") || a === "--help" || a.startsWith("--help=") || a === "-h");

/**
 * `kit update` is `update`, which people look for beside the other kit commands. Only the word kit goes: the flags, the run
 * and every check of update stay as they are. A flag's value that reads the same is never taken for the word.
 */
function updateOfKit(argv: readonly string[]): readonly string[] {
  const head = beforeEnd(argv), words = wordsPast(head, anyBoolean()), at = words[0] === "help" ? 1 : 0;
  if (words[at] !== "kit" || words[at + 1] !== "update") return argv;
  const kit = head.findIndex((word, i) => word === "kit" && wordsPast(head.slice(0, i + 1), anyBoolean()).length === at + 1);
  return argv.filter((_, i) => i !== kit);
}

export async function main(argv: readonly string[], interrupts: Interrupts = PROCESS_INTERRUPTS): Promise<number> {
  argv = updateOfKit(argv);
  // What follows `--` is never rightnow's own: kit serve and kit rollback hand it to the engine, and every other command
  // refuses it. --json, --human, --help and the command word are read from the words before it only.
  const end = beforeEnd(argv).length;
  if (argv.includes("-q")) argv = argv.map((word, i) => i < end && word === "-q" ? "--quiet" : word);
  const calm = asked(beforeEnd(argv), "quiet");
  // These three forms have no command parser. Keep duplicate and invalid flags for the usual refusal.
  if (argv.length <= 2 && (argv.length === 1 || argv.includes("--interactive") || argv.includes("--version"))) {
    argv = argv.filter(a => !/^--quiet(?:=1|=true)?$/.test(a));
  }
  const head = beforeEnd(argv);
  const afterEnd = argv.length > head.length + 1;
  const server = mcpServer(head);
  // Only the executable owns process exit on a closed pipe. Embedded callers and MCP own their streams.
  if (import.meta.main && !server) process.stdout.on("error", closedPipe);
  // A coding agent's shell answers as if --json were given, a person's terminal that carries an agent's mark does not
  // (core/agent.ts jsonByItself). A person in an agent's shell passes --human.
  // The bare --version stays one text line everywhere: the installers read exactly "rightnow X.Y.Z" from it, and an agent
  // runs the installer in its own shell. --json=true asks as --json does (args.ts asked).
  const bareVersion = argv.length === 1 && argv[0] === "--version";
  const json = asked(head, "json") || (jsonByItself() && !asked(head, "human") && !bareVersion);
  const io = processIo(json);
  if (asked(head, "human")) io.human = true;
  if (import.meta.main && renewal.enabled && !server && !localOnly) {
    if (bareVersion) installedCopy(process.execPath, process.env.RIGHTNOW_INSTALL_COPY ?? "");
    else renewal.announce(io, asked(head, "watch"), () => personHere(io, process.env));
  }
  if (argv.length === 1 && argv[0] === "--interactive") return calm ? quietly(() => screensOnce(io, interrupts)) : screensOnce(io, interrupts);
  const does = () => answer(argv, head, afterEnd, server, bareVersion, json, io, interrupts);
  const run = () => !server && screensHere(io, process.env) ? onPersonsScreen(flagsIn(head), does) : does();
  return calm ? quietly(run) : run();
}

/** `rightnow --interactive` (interactive.ts). An agent with a mark of its own, a pipe, --json and CI are refused like any flag that is not theirs. */
function screensOnce(io: Io, interrupts: Interrupts): Promise<number> | number {
  if (!personalTerminal(io, process.env) && !editorTerminal(io, process.env)) return emitError(io, "help", usage(INTERACTIVE.person, INTERACTIVE.person_step));
  return withScreens(() => main([], interrupts));
}
/** The flags of a line by their names. */
const flagsIn = (head: readonly string[]): string[] => head.filter(a => a.startsWith("--")).map(a => a.slice(2).split("=")[0]!);

async function answer(argv: readonly string[], head: readonly string[], afterEnd: boolean, server: boolean, bareVersion: boolean, json: boolean, io: Io, interrupts: Interrupts): Promise<number> {
  if (settleNetwork() && !server && !bareVersion) {
    if (json) event(io, { event: "certificate_checks_kept", variable: "NODE_TLS_REJECT_UNAUTHORIZED" });
    else io.err("NODE_TLS_REJECT_UNAUTHORIZED=0 is ignored: rightnow always checks certificates. For a company certificate, set NODE_EXTRA_CA_CERTS to its file.");
  }
  const redirected = import.meta.main && !io.tty?.out && !server;
  if (redirected) {
    io.out = line => { redirectedOutput = appendDocument(redirectedOutput, line); };
  }
  await hearsOfPrograms(head);
  const hit = commandOf(head);
  if (asked(head, "human") && asked(head, "json")) {
    // The command member is a command's own name, or help: never a word as typed.
    return emitError(io, hit ? hit.cmd.words.join(" ") : "help", usage("--human and --json do not go together."));
  }
  // The first word as the line reads before its command is known: a flag's value (--gpu b200) is no command word.
  const words = wordsPast(head, anyBoolean());
  const first = words[0];
  if (first === undefined) {
    if (afterEnd) return emitError(io, "help", nothingAfterEnd("rightnow", "Put the command and its flags before --. Run `rightnow --help` for the list."));
    // Any flag alone but --json, --human, --help and --version: say which one is not an option, never the whole help
    // with no word on what was wrong.
    const flag = head.find((a) => a !== "-h" && !OWN_FLAGS.some((n) => a === `--${n}` || a.startsWith(`--${n}=`)));
    if (flag !== undefined) {
      const person = flag === "-v" || flag === "-V" ? "Did you mean: rightnow --version" : "Try: rightnow --help";
      // Its name only, never a value typed after = (args.ts flagShown).
      const shown = flagShown(flag);
      return emitError(io, "help", Object.assign(usage(shown === null ? "A flag given is not a rightnow option." : `"${shown}" is not a rightnow option.`, "Run `rightnow --help` for the list."), { person }));
    }
    try {
      const p = parse(head, new Set(OWN_FLAGS));
      // --version=1 or --json=maybe is refused, never read as given.
      for (const n of OWN_FLAGS) bool(p, n);
      if (bool(p, "version")) return emit(io, { command: "version", data: io.json ? shellVersion() : versionData(), text: `rightnow ${VERSION}` });
    } catch (e) {
      return emitError(io, "help", e instanceof CliError ? e : describeUnexpected(e));
    }
    // Read the menu from the selected sign-in. The command picked there checks the selection again as if typed.
    const selected = process.env.RIGHTNOW_PROFILE;
    if (argv.length === 0 && personsScreen() && (personHere(io, process.env) || (!selected && editorTerminal(io, process.env)))) {
      let next: Awaited<ReturnType<typeof homeHere>>;
      try {
        next = selected ? await withProfile(loadProfile(selected).context, () => withProfilePathChecks(() => homeHere(io))) : await homeHere(io);
      } catch (e) {
        return emitError(io, "help", e instanceof CliError ? e : describeUnexpected(e));
      }
      return typeof next === "number" ? next : onPersonsScreen(flagsIn(next), () => answer(next, next, false, false, false, json, io, interrupts));
    }
    // `rightnow`, `rightnow --help` and `rightnow --json` are asked for help. The whole list only where help was asked for.
    if (asked(head, "help") || head.includes("-h")) return emit(io, topHelp());
    return emit(io, firstAnswer(io.json && offerStands()));
  }
  if (first === "help") {
    // help reads its words and --json, --human, --help and --all: any other flag is refused, as every command refuses one.
    // With --all it also reads the flags of the command named, which choose the form of its help.
    try {
      const whole = asked(head, "all"), named = whole ? wordsPast(head, anyBoolean()).slice(1) : [];
      const of = named[0] === "mcp" ? { params: MCP_HELP.params, booleans: MCP_FLAGS } : find(named)?.cmd;
      const p = shellArgs(argv, ["all", ...(whole ? of?.booleans ?? [] : [])]);
      bool(p, "all");
      only(p, ["all", ...(whole ? of?.params.map(f => f.name) ?? [] : [])]);
      if (p.rest.length) throw nothingAfterEnd("rightnow help", "Run `rightnow --help` for the list.");
      const r = helpOf(p.words.slice(1), head, whole ? p : undefined);
      return r ? emit(io, r) : emitError(io, "help", notACommand(p.words.slice(1), personHere(io, process.env), true));
    } catch (e) {
      return emitError(io, "help", e instanceof CliError ? e : describeUnexpected(e));
    }
  }
  if (first === "mcp") {
    // mcp reads its flags as every command does: --config=true prints the entry, and a typo, a stray word or words after
    // -- start no server.
    let mode: McpMode = "full";
    let selection: RunOnly | undefined;
    try {
      const p = shellArgs(argv, MCP_FLAGS);
      if (p.flags.has("run-only")) mode = "run-only";
      only(p, mode === "run-only" ? MCP_HELP.params.map(f => f.name) : MCP_FLAGS);
      for (const name of ["version-only", "plan-only", "read-only", "all"] as const) {
        if (!p.flags.has(name)) continue;
        if (!bool(p, name)) throw usage(name === "all" ? "Use --all without a value." : `Use --${name} without a value to keep this restriction.`);
        if (mode !== "full") throw usage(name === "all" ? "--all lists every tool, so it goes with no restriction." : "Choose only one MCP restriction.");
        mode = name;
      }
      if (p.rest.length) throw nothingAfterEnd("rightnow mcp", "Run `rightnow mcp --help` for what it takes.");
      const stray = p.words[1];
      if (stray !== undefined) {
        if (mode !== "full" && mode !== "all") throw usage("The restricted MCP server takes no extra words.");
        const shown = wordShown(stray);
        throw usage(shown === null ? "A word given is not an argument of rightnow mcp." : `"${shown}" is not an argument of rightnow mcp.`, "Run `rightnow mcp --help` for what it takes.");
      }
      const config = bool(p, "config");
      if (bool(p, "help")) return emit(io, mcpHelp(mode));
      if (mode === "run-only") selection = readRunOnly(p);
      // The entry an agent's host takes, with this binary's own path: printed, never written into a host's settings.
      if (config) {
        await heldToNpm();
        const entry = selection ? runOnlyEntry(selection) : mcpEntry(process.execPath, process.platform, mode);
        // npm's command is found on PATH, where another copy can come first. The entry alone does not say so.
        const byName = !selection && entry.mcpServers.rightnow.command !== process.execPath;
        if (byName && !io.json) io.err(`This entry starts the rightnow that comes first on PATH.\nIt was printed by ${VERSION} at\n  ${process.execPath}\nIf rightnow version shows another one, start that copy instead.`);
        return emit(io, { command: "mcp", data: byName ? { ...entry, printed_by: { version: VERSION, path: process.execPath }, note: "This entry starts the rightnow that comes first on PATH. Compare rightnow version --json with printed_by.version before you use it. If they differ, ask the person which copy to use." } : entry, text: JSON.stringify(entry) });
      }
    } catch (e) {
      return emitError(io, "mcp", e instanceof CliError ? planningHelp("mcp", head, e) : describeUnexpected(e));
    }
    // Nobody can answer in such a window and the agent hears nothing from it, so it closes and the agent sees that the server ended.
    if (deafWindow()) return EXIT.machine;
    // The tools are listed once. They name the road of a person's own program where a copy of one stands here and RightNow's word opens it now.
    // Nowhere else is anything asked before the agent's first call: an answer that leads there gives the line for a shell.
    const road = ["full", "all", "read-only"].includes(mode) ? programDoor() : null;
    if (road?.copyHere(process.env)) programPlaces(await road.programSays(process.env, undefined, 2_000) === "open");
    const { serve, toolName, planView, readTools, runStatusView, WAY_LIST } = await import("./mcp.ts");
    // Asked at the first answer, so no start waits for it. A copy whose own entry goes through cmd (one that npx fetched) has no better one to name.
    const note = () => mcpEntry().mcpServers.rightnow.command !== "cmd" && throughCmd() ? oldStartNote(mode) : null;
    for (const line of mcpTerminalLines(process.stdin.isTTY === true, mode)) {
      if (io.json) event(io, { event: "progress", say: line });
      else io.err(line);
    }
    switch (mode) {
      case "version-only": return serve(undefined, undefined, COMMANDS.filter(c => toolName(c) === "rightnow_version"), note);
      case "plan-only": return serve(undefined, undefined, planView(), note);
      case "read-only": return serve(undefined, undefined, readTools(), note);
      case "run-only": return serve(undefined, undefined, runStatusView(selection!), note);
      case "all": return serve(undefined, undefined, COMMANDS, note);
      case "full": return serve(undefined, undefined, WAY_LIST, note);
    }
  }
  const found = hit ?? soleMember(head, first);
  if (!found) {
    const group = groupOf(first);
    if (words.length === 1 && group.length && wantsGroupHelp(head)) {
      try {
        // Keep shortcut options such as setup --target codex --help. Check the entire
        // request before printing a successful help page, including repeated -h.
        const shortcut = group.length === 1 ? group[0] : undefined;
        const flags = new Set([...GLOBAL_FLAGS, ...(shortcut?.booleans ?? [])]);
        const p = parse(argv.map(a => a === "-h" ? "--help" : a), flags);
        for (const flag of flags) bool(p, flag);
        only(p, ["human", "quiet", ...(shortcut?.params.map(param => param.name) ?? [])]);
        if (p.rest.length) throw nothingAfterEnd("rightnow " + first);
        const selection = shortcut && selectedHelp(shortcut, head, p);
        if (shortcut && selection) return emit(io, focusedHelp(shortcut, selection));
        return emit(io, helpOf([first])!);
      } catch (e) {
        return emitError(io, first, e instanceof CliError ? e : describeUnexpected(e));
      }
    }
    // The command member is a group's own word (kit, trace, setup) or help: never a word as typed.
    return emitError(io, group.length ? first : "help", notACommand(words, personHere(io, process.env), asked(head, "help") || head.includes("-h"), head));
  }
  const name = found.cmd.words.join(" ");
  if (name === "run" && head.some(w => w === "--agent-config" || w.startsWith("--agent-config=")) &&
      !asked(head, "help") && !head.includes("-h") && !personalTerminal(io, process.env)) {
    const message = "Print a saved run entry only in your own interactive terminal.";
    if (io.json) return emitError(io, name, usage(message));
    io.err(message);
    return EXIT.usage;
  }
  let stop: ReturnType<typeof ctrlC> = null;
  let parsed: Parsed | undefined, profile: ProfileContext | undefined;
  try {
    parsed = shellArgs(argv, [...found.cmd.booleans ?? [], ...(wantsGroupHelp(head) ? ["all"] : [])], found.cmd.short);
    if (parsed.rest.length && found.cmd.engineArgs !== true) throw nothingAfterEnd(`rightnow ${name}`);
    if (bool(parsed, "help")) return emit(io, focusedHelp(found.cmd, selectedHelp(found.cmd, head, parsed), bool(parsed, "all")));
    // Normalize the alias after parsing so a flag value of "list" stays a value.
    if (name === "runs" && parsed.words[found.used] === "list") parsed.words.splice(found.used, 1);
    // A word a command does not take is refused, never ignored. The parser's words leave flag values out (login --wait 5).
    const stray = found.cmd.params.some((x) => x.positional) ? undefined : parsed.words[found.used];
    if (stray !== undefined) {
      if (name === "runs" && ID.test(stray)) throw singleRunHelp();
      if (name === "guide" && asked(head, "plan")) throw planningHelp(name, head, usage("The planning prompt takes no extra words."));
      // The word is quoted back only when it reads as a word (args.ts wordShown): a key pasted there never is.
      const shown = name === "bench" || found.cmd.words[0] === "profile" ? null : wordShown(stray);
      if ((stray === "list" || stray === "ls") && (name === "runs" || name === "catalog")) {
        throw Object.assign(new CliError("usage", `"${shown}" is not an argument of rightnow ${name}.`, "usage", `Did you mean \`rightnow ${name}\`? It is the list by itself.`, { data: { did_you_mean: name } }),
          { person: personsScreen() ? `It is the list by itself:\n  ${ownLine(name)}` : `It is the list by itself: rightnow ${name}` });
      }
      throw Object.assign(usage(shown === null ? `A word given is not an argument of rightnow ${name}.` : `"${shown}" is not an argument of rightnow ${name}.`, `Run \`rightnow ${name} --help\` for what it takes.`), {
        person: localHelp(name),
      });
    }
    if (name === "run") checkResumeTerminal(parsed, io);
    if (!found.cmd.localOnly) profile = applyProfile(parsed, found.cmd, process.env, false, line =>
      !namesRecord(line.flags) && forPerson(line, io, { person: personHere(io, process.env) }));
    stop = ctrlC(io, found.cmd.words, parsed.flags, interrupts);
    let pipeExit: number | undefined;
    if ((redirected && !json) || (import.meta.main && name === "logs" && bool(parsed, "follow"))) {
      const delivered = (status: Awaited<ReturnType<typeof writeLogPage>>) => {
        if (status === "written") return true;
        pipeExit = status === "closed" ? EXIT.ok : status === "stopped" ? STOPPED_EXIT : EXIT.failed;
        return false;
      };
      if (name === "logs" && bool(parsed, "follow")) {
        if (redirected && !json) io.logPage = async text => delivered(await writeLogPage(text, io.signal));
        else if (json) io.logRecord = async text =>
          await writeLogPage(text, io.signal, line => writeDocument(line, bytes => Bun.write(Bun.stderr, bytes))) === "written";
        else io.logRecord = async text => delivered(await writeLogPage(shownOn(text, true), io.signal));
      }
      if (name === "run" && bool(parsed, "watch")) {
        io.watchDrain = async () => {
          if (!redirectedOutput) return true;
          const status = await waitForOutput(redirectedOutput, io.signal);
          redirectedOutput = undefined;
          return delivered(status);
        };
      }
    }
    const result = await saysWhenSlow(name, parsed!, io, () => saysWhileWaiting(name, parsed!, io, () => runWithProfile(profile, io, () => found.cmd.run(parsed!, io), parsed!)));
    if (pipeExit !== undefined) {
      // A stopped watch cannot put its recovery line in the blocked pipe. A closed reader exits quietly.
      const resume = result.next?.[0];
      if (name === "run" && resume && pipeExit !== EXIT.ok) {
        const message = stop?.stopped() ? "Stopped following. No stop request was sent." : "Could not write the run updates.";
        io.err(message + "\nNext: " + humanWaitLine(nextLine(resume, true), io));
      } else if (pipeExit === EXIT.failed && resume && !stop?.stopped()) {
        io.err("Could not write the log. The last page may be incomplete.\nNext: " + humanWaitLine(nextLine(resume, true), io));
      }
      return stop?.stopped() ? STOPPED_EXIT : pipeExit;
    }
    if (stop?.forced()) return STOPPED_EXIT;
    // Keep an actual kit selection, recorded worker or report receipt on a late Ctrl-C.
    const interrupted = stop?.stopped() && !stop.keepDelivered;
    const code = emit(io, interrupted ? { ...result, exit: "stopped" }
      : name === "setup agent" && personalTerminal(io, process.env) ? afterSetup(result) : result);
    if (import.meta.main && !interrupted && code === EXIT.ok && (name === "check" || name === "catalog") && newestHint())
      besideRenewal(copy => { if (personHere(io, process.env)) beginRenewal(newestHint(), copy, undefined, io.err); });
    return stop?.stopped() && !stop.keepDelivered ? STOPPED_EXIT : code;
  } catch (e) {
    if (stop?.forced()) return STOPPED_EXIT;
    if (name === "bench" && stop?.stopped()) return stopBenchmark(io);
    if ((name === "trace metrics" || name === "trace import") && stop?.stopped()) return stopTraceRead(io, name);
    // Kit operations own their cancellation. Never hide an uncertain send, identity
    // failure or a completed worker's result under a generic stop message.
    if (stop?.stopped() && !stop.keepDelivered && !isRunMismatch(e)) {
      emit(io, stoppedHere(name, e, io.order, io, parsed?.flags));
      return STOPPED_EXIT;
    }
    // Never suggest a service call for a malformed preview or a check with unread flags after --.
    if (name === "check" && parsed?.flags.has("dry-run") && e instanceof CliError && e.hint?.startsWith("Flags of this command: ")) {
      // Only a parsed preview can recover in place. Earlier parser errors need a fresh command.
      const columns = !io.json && io.tty?.err && io.tty.errColumns;
      if (columns && jsonByItself() && Bun.stringWidth(localExample("rightnow check --dry-run --help")) > columns) {
        const step = parsed.flags.has("help") ? "Replace the help flag with --help."
          : head.length < argv.length ? "Put --help before the final --." : "Add --help to this command.";
        return emitError(io, name, usage(e.message, "Keep --dry-run and --human.\n" + step));
      }
      return emitError(io, name, planningHelp(name, head, e));
    }
    if (name === "check" && e instanceof CliError && e.code === "usage" && !e.hint &&
        (afterEnd || head.some(a => a === "--dry-run" || a.startsWith("--dry-run=")))) {
      if (!afterEnd && e instanceof RepeatedFlag && e.flag === "--gpu" &&
          head.some(a => a === "--dry-run" || a === "--dry-run=true" || a === "--dry-run=1")) {
        return emitError(io, name, usage(e.message,
          "Keep --dry-run. Use one --gpu with comma-separated choices.\nFor example, --gpu a:1,b:2\nNothing was sent."));
      }
      const missingModel = !afterEnd && parsed?.words.length === 1;
      if (missingModel) return emitError(io, name, withUsage(e, found.cmd, selectedHelp(found.cmd, head, parsed), parsed));
      return emitError(io, name, usage(e.message, "Keep --dry-run for a local preview. Nothing was sent."));
    }
    if (found.cmd.localOnly) return emitError(io, name, e instanceof CliError ? withUsage(e, found.cmd) : describeUnexpected(e));
    // A command that orders signs in again with a sign-in that may order, in the call's workspace (core/human.ts forOrder).
    const workspace = parsed?.flags.get("workspace");
    const terminal = !io.json && io.tty?.out === true && io.tty.err === true;
    if (e instanceof CliError) await withSide(e, { signal: io.signal });
    const shown = e instanceof CliError ? withUsage(e, found.cmd, selectedHelp(found.cmd, head, parsed), parsed) : describeUnexpected(e);
    // For rightnow doctor --report: the closed code and the command's own words, on this computer alone. A test's own call notes nothing.
    if (import.meta.main) {
      if (name !== "doctor") noteError(shown.code, name);
      await faultLog.record(name, e, shown, io);
    }
    return emitError(io, name, forOrder(shown,
      found.cmd.words, typeof workspace === "string" ? workspace : undefined, parsed?.flags, terminal, io.json ? {} : withProfile(profile, () => signInHere())));
  } finally {
    // A full pipe can still hold the only reply. Keep the original handlers through cleanup
    // and the bounded write. Also protect completed kit operations in a terminal.
    if (stop && (redirectedOutput || (import.meta.main && stop.keepDelivered))) drain = { signal: stop.drain(), keepDelivered: stop.keepDelivered };
    else stop?.off();
  }
}


const updating = import.meta.main && renewal.enabled && Bun.argv.length === 4 && Bun.argv[2] === "--renew-rightnow";
// RightNow's word for that road is not read yet here, so its command is known by its name.
const localOnly = import.meta.main && THEIR_PROGRAM && wordsPast(beforeEnd(Bun.argv.slice(2)), anyBoolean())[0] === "program";
if (updating) await withOneUser(() => renewal.change(Bun.argv[3])).catch(() => false);
// On Windows this same program starts a kit's server once a job holds it (kit/step-job.ts), and then does nothing else.
const startsServer = isMainThread && import.meta.main && !updating && startsHeld(Bun.argv);
if (startsServer) void startWords();
if (isMainThread && import.meta.main && !startsServer && !updating) {
  closeOwnConsole();
  const retry = !localOnly && !Bun.argv.includes("--version") && !Bun.argv.includes("report") && !Bun.argv.includes("mcp") ? faultLog.retry() : undefined;
  // The CLI a detached verify runs as (kit verify --detach) has no terminal to lose: a hangup does not stop it.
  if (process.env[DETACHED_ENV] === "1") process.on("SIGHUP", () => {});
  // The sign-in keeper (login --json, RIGHTNOW_LOGIN_KEEPER) waits on the browser the same way: the terminal that
  // started it may close, and the sign-in keeps waiting until it is approved or it expires.
  if (process.env.RIGHTNOW_LOGIN_KEEPER === "1") process.on("SIGHUP", () => {});
  // The program that lends this computer after its call ended (own/keeper.ts) goes on without a terminal, as its question said.
  if (process.env.RIGHTNOW_LEND_KEEPER) process.on("SIGHUP", () => {});
  // A token refresh under way is let finish before the process ends (kit/report.ts, auth/session.ts): its answer was
  // already printed, and the rotated refresh token is saved.
  const end = (code: number) => Promise.all([settled(), retry]).then(() => finish(code));
  // Windows is asked once who runs this program (auth/store.ts), in place of once for each folder that is looked at.
  const failed = async (error: unknown) => {
    try {
      const head = beforeEnd(Bun.argv.slice(2));
      const command = commandOf(head)?.cmd.words.join(" ") ?? (mcpServer(head) ? "mcp" : "help");
      if (!localOnly) await faultLog.record(command, error, describeUnexpected(error), processIo(asked(head, "json")));
    } catch { /* The original exit stands. */ }
    return end(EXIT.failed);
  };
  process.once("uncaughtException", failed);
  process.once("unhandledRejection", failed);
  withOneUser(() => main(Bun.argv.slice(2))).then(end, failed);
}
