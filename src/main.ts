#!/usr/bin/env bun
import { installCommand } from "./api/client.ts";
import { COMMANDS, commandHelp, find, groupHelp, groupInOrder, groupOf, helpResult, helpText, MCP_CONFIG, MCP_SUMMARY, withUsage } from "./commands.ts";
import { agentShell } from "./core/agent.ts";
import { parse, type Parsed } from "./core/args.ts";
import { CliError, describeUnexpected, EXIT, usage } from "./core/errors.ts";
import { forOrder } from "./core/human.ts";
import { emit, emitError, mcpEntry, processIo, shellQuote, type Io, type Result } from "./core/output.ts";
import { marks } from "./core/style.ts";
import { DETACHED_ENV } from "./kit/local.ts";
import { ID } from "./kit/manifest.ts";
import { reportsSettled } from "./kit/report.ts";
import { VERSION } from "./core/version.ts";

/** Help for `rightnow help <words>`: everything, one command, or the commands under `kit` or `trace`. null when the words name none. */
function helpOf(words: readonly string[]): Result | null {
  if (words.length === 0) return helpResult(COMMANDS, helpText());
  const hit = find(words);
  if (hit && hit.used === words.length) return helpResult([hit.cmd], commandHelp(hit.cmd));
  const group = words.length === 1 ? groupOf(words[0]!) : [];
  return group.length ? helpResult(group, groupHelp(words[0]!)) : null;
}

/**
 * Words a person types for a command that has another name here. Spelling alone would point them elsewhere (upgrade is
 * near update, which takes a newer kit, and ls is near logs), so these are read first.
 */
function otherName(word: string): string | undefined {
  if (word === "upgrade" || word === "self-update") return `To update rightnow itself, run its installer again: ${installCommand()}\nrightnow update takes a newer kit.`;
  if (["ls", "list", "status", "ps"].includes(word)) return "Did you mean: rightnow runs";
  if (["auth", "signin", "sign-in"].includes(word)) return "Did you mean: rightnow login";
  return undefined;
}

/**
 * Words that name no command. Under `kit` or `trace` the hint lists that word's commands. That hint is the agent's, under
 * --json. A person reads one short line instead, the error's own `person` member (core/output.ts personHint prints it,
 * errorBody never does): the command a known other name stands for (otherName), else the nearest command when one is
 * close, else the group's words and where its help is.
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
  if (group.length === 0) {
    const other = otherName(head ?? "");
    const close = near(head ?? "", [...new Set([...COMMANDS.map((c) => c.words[0]!), "mcp", "help"])]);
    // A command reaches here only through `rightnow help` (help mcp, help run extra): it points at its own help, never at itself.
    const person = other ?? (close === undefined || close === "help" ? "Try: rightnow --help" : close === head ? `Try: rightnow ${close} --help` : `Did you mean: rightnow ${close}`);
    return Object.assign(usage(`"${head}" is not a rightnow command.`, "Run `rightnow --help` for the list."), { person });
  }
  const list = group.map((c) => `rightnow ${c.words.join(" ")}`).join(", ");
  const subs = groupInOrder(head!).map((c) => c.words.slice(1).join(" "));
  const close = second === undefined ? undefined : near(second, subs);
  const person = close ? `Did you mean: rightnow ${head} ${close}` : `Commands: ${subs.join(", ")}\nTry: rightnow ${head} --help`;
  return Object.assign(usage(second === undefined ? `rightnow ${head} needs one more word.` : `"${second}" is not a ${head} command.`, `The ${head} commands: ${list}. Help on one: ${list.split(", ")[0]} --help`), { person });
}

/**
 * A reader that goes away early (rightnow logs RUN --follow | head -1) ends the CLI quietly, with exit 0 and nothing
 * printed, as a closed pipe ends any Unix tool. Bun reports the failed write as an error event on stdout, which with no
 * listener prints a stack trace and exits 1. Any other error on stdout is thrown as before. A token refresh a kit report
 * started is let finish first, the way the process always ends (reportsSettled).
 */
function closedPipe(e: NodeJS.ErrnoException): void {
  if (e?.code !== "EPIPE") throw e;
  void reportsSettled().then(() => process.exit(EXIT.ok));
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
 * Ctrl-C while `run --watch`, `run --wait` or `logs --follow` runs: the first press stops following (or waiting), never
 * the run, and the command prints how to come back, under --json as its one document. A second press ends the CLI at
 * once. Both exit 130, never 0, so `rightnow run RUN --watch && rightnow kit pull RUN` does not pull. Only these get a
 * handler: every other command keeps the default, and the kit's own steps, update and trace record keep their own
 * (they pass the stop to the engine's process group, or hold it until a file is written). null for any other command.
 */
export function ctrlC(io: Io, words: readonly string[], flags: ReadonlyMap<string, unknown>, sig: Interrupts = PROCESS_INTERRUPTS): { stopped(): boolean; off(): void } | null {
  const follows = words.length === 1 && ((words[0] === "run" && (flags.has("watch") || flags.has("wait"))) || (words[0] === "logs" && flags.has("follow")));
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
 * a network error, only that the run goes on and the same line goes on with it.
 */
function stoppedHere(command: string, argv: readonly string[]): Result {
  const again = ["rightnow", ...argv.filter((a) => a !== "--json" && a !== "--human")].map(shellQuote).join(" ");
  return { command, data: { stopped: true }, text: `${marks().going} Stopped. The run keeps going on RightNow.\nNext: ${again}` };
}

/**
 * What `rightnow mcp` says on stderr when a person types it in a terminal: it waits for a host, and how to stop it. A
 * host starts it on pipes and never sees these lines, and stdout stays the protocol's.
 */
export function mcpTerminalLines(isTTY: boolean): string[] {
  return isTTY ? ["rightnow mcp serves a coding agent's host over stdin and stdout. To add it to a host: rightnow mcp --config", "Ctrl-C stops it."] : [];
}

/** `rightnow mcp` as the server (no --config, no --help): it keeps its own handler, and a client that stops reading never ends it. */
const mcpServer = (argv: readonly string[]): boolean => argv.find((a) => !a.startsWith("-")) === "mcp" && !argv.some((a) => a === "--config" || a === "--help" || a === "-h");

export async function main(argv: readonly string[], interrupts: Interrupts = PROCESS_INTERRUPTS): Promise<number> {
  if (!mcpServer(argv)) process.stdout.on("error", closedPipe);
  // A coding agent's shell (AI_AGENT or CLAUDECODE=1) answers as if --json were given. A person in that shell passes --human.
  // The bare --version stays one text line everywhere: the installers read exactly "rightnow X.Y.Z" from it, and an agent
  // runs the installer in its own shell.
  const bareVersion = argv.length === 1 && argv[0] === "--version";
  const json = argv.includes("--json") || (agentShell() && !argv.includes("--human") && !bareVersion);
  const io = processIo(json);
  if (argv.includes("--human") && argv.includes("--json")) {
    return emitError(io, argv.find((a) => !a.startsWith("-")) ?? "help", usage("--human and --json do not go together."));
  }
  const first = argv.find((a) => !a.startsWith("-"));
  if (first === undefined) {
    if (argv.includes("--version")) return emit(io, { command: "version", data: { version: VERSION }, text: `rightnow ${VERSION}` });
    // `rightnow`, `rightnow --help` and `rightnow --json` are asked for help. Any other flag alone names no command.
    if (argv.every((a) => a === "--json" || a === "--human" || a === "--help" || a === "-h")) return emit(io, helpResult(COMMANDS, helpText()));
    // Any other flag alone: say which one is not an option, never the whole help with no word on what was wrong.
    const flag = argv.find((a) => a.startsWith("-") && !["--json", "--human", "--help", "-h"].includes(a));
    const person = flag === "-v" || flag === "-V" ? "Did you mean: rightnow --version" : "Try: rightnow --help";
    return emitError(io, "help", Object.assign(usage(`"${flag}" is not a rightnow option.`, "Run `rightnow --help` for the list."), { person }));
  }
  if (first === "help") {
    const words = argv.filter((a) => !a.startsWith("-")).slice(1);
    const r = helpOf(words);
    return r ? emit(io, r) : emitError(io, "help", notACommand(words));
  }
  if (first === "mcp") {
    // The entry an agent's host takes, with this binary's own path: printed, never written into a host's settings.
    if (argv.includes("--config")) {
      const entry = mcpEntry();
      return emit(io, { command: "mcp", data: entry, text: JSON.stringify(entry) });
    }
    if (argv.includes("--help") || argv.includes("-h")) {
      // The same Usage, Options and Example shape as every command's help. --json keeps its own document.
      const text = commandHelp({ words: ["mcp"], summary: MCP_SUMMARY, params: [{ name: "config", type: "boolean", description: MCP_CONFIG }] });
      return emit(io, { command: "mcp", data: { name: "mcp", summary: MCP_SUMMARY, flags: [{ name: "config", description: MCP_CONFIG }] }, text });
    }
    const { serve } = await import("./mcp.ts");
    for (const line of mcpTerminalLines(process.stdin.isTTY === true)) process.stderr.write(`${line}\n`);
    return serve();
  }
  const words = argv.filter((a) => !a.startsWith("-"));
  const hit = find(words);
  if (!hit) {
    if (groupOf(first).length && (argv.includes("--help") || argv.includes("-h"))) return emit(io, helpOf([first])!);
    return emitError(io, first, notACommand(words));
  }
  const name = hit.cmd.words.join(" ");
  let stop: ReturnType<typeof ctrlC> = null;
  let parsed: Parsed | undefined;
  try {
    parsed = parse(argv, new Set(["json", "human", "help", ...(hit.cmd.booleans ?? [])]));
    parsed.flags.delete("json");
    parsed.flags.delete("human");
    if (parsed.flags.has("help")) return emit(io, helpResult([hit.cmd], commandHelp(hit.cmd)));
    // A word a command does not take is refused, never ignored. The parser's words leave flag values out (login --wait 5).
    const stray = hit.cmd.params.some((x) => x.positional) ? undefined : parsed.words[hit.used];
    if (stray !== undefined) {
      throw Object.assign(usage(`"${stray}" is not an argument of rightnow ${name}.`, `Run \`rightnow ${name} --help\` for what it takes.`), {
        // Only a word in a run id's shape is guessed as one: runs list is pointed at runs' help, not at run list.
        person: name === "runs" && ID.test(stray) ? `Did you mean: rightnow run ${stray}` : `Try: rightnow ${name} --help`,
      });
    }
    stop = ctrlC(io, hit.cmd.words, parsed.flags, interrupts);
    const code = emit(io, await hit.cmd.run(parsed, io));
    return stop?.stopped() ? STOPPED_EXIT : code;
  } catch (e) {
    // Stopped with Ctrl-C: whatever the stopped read threw, the person reads that the run goes on.
    if (stop?.stopped()) {
      emit(io, stoppedHere(name, argv));
      return STOPPED_EXIT;
    }
    // A command that orders signs in again with a sign-in that may order, in the call's workspace (core/human.ts forOrder).
    const workspace = parsed?.flags.get("workspace");
    return emitError(io, name, forOrder(e instanceof CliError ? withUsage(e, hit.cmd) : describeUnexpected(e), hit.cmd.words, typeof workspace === "string" ? workspace : undefined));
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
  // A token refresh a kit report started is let finish before the process ends (kit/report.ts): its answer was already
  // printed, and the rotated refresh token is saved.
  const end = (code: number) => reportsSettled().then(() => process.exit(code));
  main(Bun.argv.slice(2)).then(end, () => end(EXIT.failed));
}
