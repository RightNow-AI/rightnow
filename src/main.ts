#!/usr/bin/env bun
import { installCommand } from "./api/client.ts";
import { refreshesSettled } from "./auth/session.ts";
import { COMMANDS, commandHelp, find, groupHelp, groupInOrder, groupOf, helpResult, helpText, MCP_CONFIG, MCP_SUMMARY, withUsage } from "./commands.ts";
import { agentShell } from "./core/agent.ts";
import { asked, beforeEnd, bool, flagShown, only, parse, wordShown, wordsPast, type Parsed } from "./core/args.ts";
import { CliError, describeUnexpected, EXIT, usage } from "./core/errors.ts";
import { forOrder } from "./core/human.ts";
import { emit, emitError, mcpEntry, processIo, shellQuote, type Io, type Result } from "./core/output.ts";
import { marks } from "./core/style.ts";
import { DETACHED_ENV } from "./kit/local.ts";
import { ID } from "./kit/manifest.ts";
import { reportsSettled } from "./kit/report.ts";
import { VERSION } from "./core/version.ts";

/** `rightnow mcp --help` and `rightnow help mcp`: the same Usage, Options and Example shape as every command's help. --json keeps its own document. */
function mcpHelp(): Result {
  const text = commandHelp({ words: ["mcp"], summary: MCP_SUMMARY, params: [{ name: "config", type: "boolean", description: MCP_CONFIG }] });
  return { command: "mcp", data: { name: "mcp", summary: MCP_SUMMARY, flags: [{ name: "config", description: MCP_CONFIG }] }, text };
}

/** Help for `rightnow help <words>`: everything, one command, mcp, or the commands under `kit` or `trace`. null when the words name none. */
function helpOf(words: readonly string[]): Result | null {
  if (words.length === 0 || (words.length === 1 && words[0] === "help")) return helpResult(COMMANDS, helpText());
  if (words.length === 1 && words[0] === "mcp") return mcpHelp();
  const hit = find(words);
  if (hit && hit.used === words.length) return helpResult([hit.cmd], commandHelp(hit.cmd));
  const group = words.length === 1 ? groupOf(words[0]!) : [];
  return group.length ? helpResult(group, groupHelp(words[0]!)) : null;
}

/**
 * Words a person types for a command that has another name here. Spelling alone would point them elsewhere (upgrade is
 * near update, which takes a newer kit, and ls is near logs), so these are read first.
 */
function otherName(word: string): { person: string; command?: string } | undefined {
  if (word === "upgrade" || word === "self-update") return { person: `To update rightnow itself, run its installer again: ${installCommand()}\nrightnow update takes a newer kit.` };
  if (["ls", "list", "status", "ps"].includes(word)) return { person: "Did you mean: rightnow runs", command: "runs" };
  if (["auth", "signin", "sign-in"].includes(word)) return { person: "Did you mean: rightnow login", command: "login" };
  return undefined;
}

/**
 * Words that name no command. Under `kit` or `trace` the hint lists that word's commands. That hint is the agent's, under
 * --json. A person reads one short line instead, the error's own `person` member (core/output.ts personHint prints it,
 * errorBody never does): the command a known other name stands for (otherName), else the nearest command when one is
 * close, else the group's words and where its help is. The command meant, when there is one, is the agent's too: first
 * in the hint, and as error.data.did_you_mean, command words only.
 */
function notACommand(words: readonly string[]): CliError {
  const [head, second] = words;
  const group = groupOf(head ?? "");
  // The closest name as difflib reads it: twice the longest common subsequence over both lengths, at least 0.6.
  const near = (typed: string, names: readonly string[]): string | undefined => {
    const ratio = (b: string) => {
      let row: number[] = new Array<number>(b.length + 1).fill(0);
      for (const ch of typed) {
        const next = [0];
        for (let j = 0; j < b.length; j++) next.push(ch === b[j] ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!));
        row = next;
      }
      return (2 * row[b.length]!) / (typed.length + b.length);
    };
    let best: string | undefined;
    let top = 0;
    for (const n of names) {
      const r = ratio(n);
      if (r >= 0.6 && r > top) [best, top] = [n, r];
    }
    return best;
  };
  // The command meant, as the agent reads it: first in the hint, and as error.data.did_you_mean.
  const meant = (command: string | undefined, hint: string, message: string, person: string): CliError =>
    Object.assign(
      command === undefined ? usage(message, hint) : new CliError("usage", message, "usage", `Did you mean \`rightnow ${command}\`? ${hint}`, { data: { did_you_mean: command } }),
      { person },
    );
  if (group.length === 0) {
    const other = otherName(head ?? "");
    const close = near(head ?? "", [...new Set([...COMMANDS.map((c) => c.words[0]!), "mcp", "help"])]);
    // A command reaches here only through `rightnow help` (help run extra): it points at its own help, never at itself.
    const guess = close === undefined || close === "help" || close === head ? undefined : close;
    const person = other?.person ?? (close === undefined || close === "help" ? "Try: rightnow --help" : close === head ? `Try: rightnow ${close} --help` : `Did you mean: rightnow ${close}`);
    // The word is quoted back only when it reads as one (args.ts wordShown): a key pasted there never is.
    const shown = wordShown(head ?? "");
    return meant(other === undefined ? guess : other.command, "Run `rightnow --help` for the list.", shown === null ? "A word given is not a rightnow command." : `"${shown}" is not a rightnow command.`, person);
  }
  const list = group.map((c) => `rightnow ${c.words.join(" ")}`).join(", ");
  const subs = groupInOrder(head!).map((c) => c.words.slice(1).join(" "));
  const close = second === undefined ? undefined : near(second, subs);
  const shown = second === undefined ? null : wordShown(second);
  const person = close ? `Did you mean: rightnow ${head} ${close}` : `Commands: ${subs.join(", ")}\nTry: rightnow ${head} --help`;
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

/** The flags rightnow reads with no command: --json, --human, --help (and -h) and --version. */
const OWN_FLAGS = ["json", "human", "help", "version"] as const;

/** Every flag that takes no value in some command (and mcp's --config): the words before a command read past these alone. */
const ANY_BOOLEAN: ReadonlySet<string> = new Set([...OWN_FLAGS, "config", ...COMMANDS.flatMap((c) => c.booleans ?? [])]);

/**
 * The command a line names, wherever its flags stand: each command reads the line as its own parser does (its booleans
 * take no value, every other flag takes the word after it), so `--gpu b200 check MODEL` is check with --gpu b200. The
 * longest command wins, as find() picks it. Only the words before `--` are read.
 */
function commandOf(head: readonly string[]): ReturnType<typeof find> {
  let best: ReturnType<typeof find> = null;
  for (const cmd of COMMANDS) {
    const words = wordsPast(head, new Set(["json", "human", "help", ...(cmd.booleans ?? [])]));
    if (cmd.words.every((w, i) => words[i] === w) && (!best || cmd.words.length > best.used)) best = { cmd, used: cmd.words.length };
  }
  return best;
}

/**
 * A reader that goes away early (rightnow logs RUN --follow | head -1) ends the CLI quietly, with exit 0 and nothing
 * printed, as a closed pipe ends any Unix tool. Bun reports the failed write as an error event on stdout, which with no
 * listener prints a stack trace and exits 1. Any other error on stdout is thrown as before. A token refresh under way is
 * let finish first, the way the process always ends (settled).
 */
function closedPipe(e: NodeJS.ErrnoException): void {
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

/**
 * A group of one command typed with no second word runs that command: `rightnow setup` is `rightnow setup agent`. The
 * words are read as that command's parser reads them, so a flag's value (setup --workspace acme) is no second word.
 * `rightnow setup --help` still shows the group's help. null when the group has another size or a second word was typed.
 */
function soleMember(head: readonly string[], first: string): ReturnType<typeof find> {
  const group = groupOf(first);
  if (group.length !== 1 || head.includes("--help") || head.includes("-h")) return null;
  const cmd = group[0]!;
  const words = wordsPast(head, new Set(["json", "human", "help", ...(cmd.booleans ?? [])]));
  return words.length === 1 && words[0] === first ? { cmd, used: 1 } : null;
}

/** The exit code of a follow or a wait the person stopped with Ctrl-C: 130, as a POSIX shell reports an interrupt. */
export const STOPPED_EXIT = EXIT.stopped;

/** Where a Ctrl-C comes from and how the CLI ends at once: the process itself, or a test's stand-in. */
export interface Interrupts {
  on(signal: "SIGINT", press: () => void): unknown;
  off(signal: "SIGINT", press: () => void): unknown;
  exit(code: number): void;
}

const PROCESS_INTERRUPTS: Interrupts = {
  on: (signal, press) => process.on(signal, press),
  off: (signal, press) => process.off(signal, press),
  exit: (code) => process.exit(code),
};

/**
 * Ctrl-C while `run --watch`, `run --wait`, `logs --follow` or `optimize --wait` runs: the first press stops following
 * (or waiting), never the run, and the command prints how to come back, under --json as its one document. A run is
 * stopped on its run page (`rightnow stop` prints it), never by a Ctrl-C. A second press ends the CLI at
 * once. Both exit 130, never 0, so `rightnow run RUN --watch && rightnow kit pull RUN` does not pull. Only these get a
 * handler: every other command keeps the default, and the kit's own steps, update and trace record keep their own
 * (they pass the stop to the engine's process group, or hold it until a file is written). null for any other command.
 */
export function ctrlC(io: Io, words: readonly string[], flags: ReadonlyMap<string, unknown>, sig: Interrupts = PROCESS_INTERRUPTS): { stopped(): boolean; off(): void } | null {
  const follows = words.length === 1 && ((words[0] === "run" && (flags.has("watch") || flags.has("wait"))) || (words[0] === "logs" && flags.has("follow")) || (words[0] === "optimize" && flags.has("wait")));
  if (!follows) return null;
  const stop = new AbortController();
  io.signal = stop.signal;
  const press = (): void => {
    if (stop.signal.aborted) sig.exit(STOPPED_EXIT);
    else stop.abort();
  };
  sig.on("SIGINT", press);
  return { stopped: () => stop.signal.aborted, off: () => void sig.off("SIGINT", press) };
}

/**
 * What a stopped follow or wait prints when the command could not say it itself (it was stopped inside a read): never
 * a network error, only that the run goes on and the same line goes on with it. An order stopped before its handoff
 * never claims a run: stopped before its ask went out, nothing was asked; stopped after, the same line reads where the
 * ask stands, and RightNow never opens a second run for the model while one is open.
 */
export function stoppedHere(command: string, argv: readonly string[], e: unknown): Result {
  const again = ["rightnow", ...argv.filter((a) => a !== "--json" && a !== "--human")].map(shellQuote).join(" ");
  const m = marks();
  if (command === "optimize") {
    const unsent = e instanceof CliError && e.code === "call_cancelled";
    const said = unsent ? "Stopped before the ask went out. Nothing was asked." : "Stopped waiting here. The same line again reads where the ask stands, and never opens a second run for this model while one is open.";
    return { command, data: { stopped: true, ...(unsent ? { asked: false } : {}) }, text: `${m.going} ${said}\nNext: ${again}` };
  }
  return { command, data: { stopped: true }, text: `${m.going} Stopped. The run keeps going on RightNow.\nNext: ${again}` };
}

/**
 * What `rightnow mcp` says on stderr when a person types it in a terminal: it waits for a host, and how to stop it. A
 * host starts it on pipes and never sees these lines, and stdout stays the protocol's.
 */
export function mcpTerminalLines(isTTY: boolean): string[] {
  return isTTY ? ["rightnow mcp serves a coding agent's host over stdin and stdout. To add it to a host: rightnow mcp --config", "Ctrl-C stops it."] : [];
}

/** `rightnow mcp` as the server (no --config, no --help): it keeps its own handler, and a client that stops reading never ends it. */
const mcpServer = (head: readonly string[]): boolean =>
  wordsPast(head, ANY_BOOLEAN)[0] === "mcp" && !head.some((a) => a === "--config" || a.startsWith("--config=") || a === "--help" || a.startsWith("--help=") || a === "-h");

export async function main(argv: readonly string[], interrupts: Interrupts = PROCESS_INTERRUPTS): Promise<number> {
  // What follows `--` is never rightnow's own: kit serve and kit rollback hand it to the engine, and every other command
  // refuses it. --json, --human, --help and the command word are read from the words before it only.
  const head = beforeEnd(argv);
  const afterEnd = argv.length > head.length + 1;
  if (!mcpServer(head)) process.stdout.on("error", closedPipe);
  // A coding agent's shell (AI_AGENT or CLAUDECODE=1) answers as if --json were given. A person in that shell passes --human.
  // The bare --version stays one text line everywhere: the installers read exactly "rightnow X.Y.Z" from it, and an agent
  // runs the installer in its own shell. --json=true asks as --json does (args.ts asked).
  const bareVersion = argv.length === 1 && argv[0] === "--version";
  const json = asked(head, "json") || (agentShell() && !asked(head, "human") && !bareVersion);
  const io = processIo(json);
  const hit = commandOf(head);
  if (asked(head, "human") && asked(head, "json")) {
    // The command member is a command's own name, or help: never a word as typed.
    return emitError(io, hit ? hit.cmd.words.join(" ") : "help", usage("--human and --json do not go together."));
  }
  // The first word as the line reads before its command is known: a flag's value (--gpu b200) is no command word.
  const words = wordsPast(head, ANY_BOOLEAN);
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
      if (bool(p, "version")) return emit(io, { command: "version", data: { version: VERSION }, text: `rightnow ${VERSION}` });
    } catch (e) {
      return emitError(io, "help", e instanceof CliError ? e : describeUnexpected(e));
    }
    // `rightnow`, `rightnow --help` and `rightnow --json` are asked for help.
    return emit(io, helpResult(COMMANDS, helpText()));
  }
  if (first === "help") {
    // help reads its words and --json, --human and --help: any other flag is refused, as every command refuses one.
    try {
      const p = parse(argv, new Set(["json", "human", "help"]));
      bool(p, "json");
      bool(p, "human");
      p.flags.delete("json");
      p.flags.delete("human");
      only(p, []);
      if (p.rest.length) throw nothingAfterEnd("rightnow help", "Run `rightnow --help` for the list.");
      const r = helpOf(p.words.slice(1));
      return r ? emit(io, r) : emitError(io, "help", notACommand(p.words.slice(1)));
    } catch (e) {
      return emitError(io, "help", e instanceof CliError ? e : describeUnexpected(e));
    }
  }
  if (first === "mcp") {
    // mcp reads its flags as every command does: --config=true prints the entry, and a typo, a stray word or words after
    // -- start no server.
    try {
      const p = parse(argv, new Set(["json", "human", "help", "config"]));
      bool(p, "json");
      bool(p, "human");
      p.flags.delete("json");
      p.flags.delete("human");
      only(p, ["config"]);
      if (p.rest.length) throw nothingAfterEnd("rightnow mcp", "Run `rightnow mcp --help` for what it takes.");
      const stray = p.words[1];
      if (stray !== undefined) {
        const shown = wordShown(stray);
        throw usage(shown === null ? "A word given is not an argument of rightnow mcp." : `"${shown}" is not an argument of rightnow mcp.`, "Run `rightnow mcp --help` for what it takes.");
      }
      // The entry an agent's host takes, with this binary's own path: printed, never written into a host's settings.
      if (bool(p, "config")) {
        const entry = mcpEntry();
        return emit(io, { command: "mcp", data: entry, text: JSON.stringify(entry) });
      }
      if (bool(p, "help")) return emit(io, mcpHelp());
    } catch (e) {
      return emitError(io, "mcp", e instanceof CliError ? e : describeUnexpected(e));
    }
    const { serve } = await import("./mcp.ts");
    for (const line of mcpTerminalLines(process.stdin.isTTY === true)) process.stderr.write(`${line}\n`);
    return serve();
  }
  const found = hit ?? soleMember(head, first);
  if (!found) {
    if (groupOf(first).length && (head.includes("--help") || head.includes("-h"))) return emit(io, helpOf([first])!);
    // The command member is a group's own word (kit, trace, setup) or help: never a word as typed.
    return emitError(io, groupOf(first).length ? first : "help", notACommand(words));
  }
  const name = found.cmd.words.join(" ");
  let stop: ReturnType<typeof ctrlC> = null;
  let parsed: Parsed | undefined;
  try {
    parsed = parse(argv, new Set(["json", "human", "help", ...(found.cmd.booleans ?? [])]));
    // --json=maybe is refused, in the form asked (args.ts asked), never read as text.
    bool(parsed, "json");
    bool(parsed, "human");
    parsed.flags.delete("json");
    parsed.flags.delete("human");
    if (parsed.rest.length && found.cmd.engineArgs !== true) throw nothingAfterEnd(`rightnow ${name}`);
    if (bool(parsed, "help")) return emit(io, helpResult([found.cmd], commandHelp(found.cmd)));
    // A word a command does not take is refused, never ignored. The parser's words leave flag values out (login --wait 5).
    const stray = found.cmd.params.some((x) => x.positional) ? undefined : parsed.words[found.used];
    if (stray !== undefined) {
      // The word is quoted back only when it reads as a word (args.ts wordShown): a key pasted there never is.
      const shown = wordShown(stray);
      throw Object.assign(usage(shown === null ? `A word given is not an argument of rightnow ${name}.` : `"${shown}" is not an argument of rightnow ${name}.`, `Run \`rightnow ${name} --help\` for what it takes.`), {
        // Only a word in a run id's shape is guessed as one: runs list is pointed at runs' help, not at run list.
        person: name === "runs" && shown !== null && ID.test(stray) ? `Did you mean: rightnow run ${stray}` : `Try: rightnow ${name} --help`,
      });
    }
    stop = ctrlC(io, found.cmd.words, parsed.flags, interrupts);
    const code = emit(io, await found.cmd.run(parsed, io));
    // An order's result says itself whether it stopped (its wait ends exit 130 with data.stopped): an ask that went out
    // and came back whole keeps its own exit, so a press during it never reads as nothing asked.
    return stop?.stopped() && found.cmd.words[0] !== "optimize" ? STOPPED_EXIT : code;
  } catch (e) {
    // Stopped with Ctrl-C: whatever the stopped read threw, the person reads that the run goes on.
    if (stop?.stopped()) {
      emit(io, stoppedHere(name, argv, e));
      return STOPPED_EXIT;
    }
    // A command that orders signs in again with a sign-in that may order, in the call's workspace (core/human.ts forOrder).
    const workspace = parsed?.flags.get("workspace");
    return emitError(io, name, forOrder(e instanceof CliError ? withUsage(e, found.cmd) : describeUnexpected(e), found.cmd.words, typeof workspace === "string" ? workspace : undefined));
  } finally {
    stop?.off();
  }
}


if (import.meta.main) {
  // The CLI a detached verify runs as (kit verify --detach) has no terminal to lose: a hangup does not stop it.
  if (process.env[DETACHED_ENV] === "1") process.on("SIGHUP", () => {});
  // The sign-in keeper (login --json, RIGHTNOW_LOGIN_KEEPER) waits on the browser the same way: the terminal that
  // started it may close, and the sign-in keeps waiting until it is approved or it expires.
  if (process.env.RIGHTNOW_LOGIN_KEEPER === "1") process.on("SIGHUP", () => {});
  // A token refresh under way is let finish before the process ends (kit/report.ts, auth/session.ts): its answer was
  // already printed, and the rotated refresh token is saved.
  const end = (code: number) => settled().then(() => process.exit(code));
  main(Bun.argv.slice(2)).then(end, () => end(EXIT.failed));
}
