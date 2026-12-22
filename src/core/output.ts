import { agentShell, servesKits } from "./agent.ts";
import { ERRORS, retrySafe } from "./codes.ts";
import { blocksRetry, CliError, EXIT, type ExitName } from "./errors.ts";
import { writeProgress } from "./stderr.ts";
import { colourOn, marks, paintHelp, paintLines, rows } from "./style.ts";
import { untrustedPaths } from "./untrusted.ts";
import { checkedRunSettings } from "./run-settings.ts";
import { checkedRunModelHash, checkedRunPageHash, checkedWorkspaceId, humanReadLine, readFlags, resolvedRevision, SLUG, type RunScope } from "./read-workspace.ts";

/**
 * One result per command. With --json the CLI prints exactly one JSON document on stdout and nothing else, so a coding
 * agent can parse it; without it, a short human text. Progress goes to stderr only: a person's lines in a terminal,
 * and under --json zero or more JSON lines {event, ...} (event() below).
 */
export const RESULT_SCHEMA = "rightnow-cli-result.v1";

/** Fields present on every tool and terminal result, including refusals.
 * Keep discovery small. The catalog describes the individual data and error variants. */
export function resultHeaderSchema() {
  return {
    type: "object",
    required: ["schema", "ok", "command", "exit"],
    properties: {
      schema: { const: RESULT_SCHEMA },
      ok: { type: "boolean" },
      command: { type: "string" },
      exit: { type: "integer" },
    },
  };
}

/** One step an agent can take next: the exact command line, and the same step as the MCP tool call (null when the step has no tool form, as a --watch does not: watch is not an MCP flag). */
export interface Next {
  argv: string[];
  tool: string | null;
  arguments: Record<string, unknown>;
}

/** The steps only a person takes, as closed words. */
export const HUMAN_ACTIONS = ["approve_terminal", "sign_in", "pay", "end_run", "free_gpus", "start_run", "answer"] as const;
export type HumanAction = (typeof HUMAN_ACTIONS)[number];

/**
 * A step only a person can take (approve this terminal, sign in, pay, end a run, stop what serves on the GPUs a kit
 * needs), printed as `human` beside data or error under --json and over MCP: the one RightNow page to open, the code to
 * type there when there is one, and the exact command the agent runs next to wait for it. The CLI never takes that step
 * itself.
 */
export interface Human {
  action: HumanAction;
  /** The run (the order) a pay, end_run or free_gpus block is for. A start_run block names none: no run exists before Start. */
  run?: string;
  link: string;
  code?: string;
  /** One sentence for the person, shown word for word: what is theirs to do and where. The CLI's own words. */
  say: string;
  wait_command: string;
}

/** A lock keeps the existing pay block shape but never asks for a payment. */
export const LOCK_SAY_HEAD = "This kit is locked.";
export const CHECK_KIT_HEAD = "Check kit access on the run page";
export const KIT_SAY_HEAD = "Pay for the kit on its run page";
/** Check can estimate a run without confirming that the engine can run the model. */
export const BEFORE_START = "Some checks happen after Start. If RightNow cannot run this model, the full hold goes back to your balance, not your card. A run that finds no gain has no kit, and it can still be charged.";
export const DASHBOARD_FUNDS = "If Start asks for a card payment, check the amount there. Once it is paid, the run starts by itself. Do not press Start again. Adding funds elsewhere starts no run.";
export const START_SAY_HEAD = BEFORE_START + " Press Start on the run's page";
export const FUNDS_SAY_HEAD = BEFORE_START + " Only the workspace owner can add funds";

const HUMAN_WORDS: Record<HumanAction, string> = {
  approve_terminal: "Authorize this terminal",
  sign_in: "this terminal needs a sign-in the workspace owner authorizes.",
  pay: "pay on the run's page.",
  end_run: "end the run on its page, if you want it ended.",
  free_gpus: "stop what serves on the GPUs the kit needs.",
  start_run: "press Start on the Start page. Skip this step if you already pressed it.",
  answer: "answer the question on the run's page.",
};

/** For a CLI-generated continuation. In an agent shell the next invocation defaults to JSON again. */
export function humanWaitLine(line: string, io?: Pick<Io, "entry" | "json">): string {
  return line.replace(/ --json$/, io?.entry === "shell" && !io.json && agentShell() ? " --human" : "");
}

/** Terminal guidance only. Keep the structured login step and browser approval unchanged. */
export function humanLoginLine(step: Next): string {
  return humanWaitLine(nextLine(step, true), { entry: "shell", json: false });
}

/**
 * A human block as a person reads it in a terminal. With `person` (a person's own terminal: stdout a terminal, --json
 * off), a pay block's line to run is the person's own command, `rightnow run <id> --watch`, which follows the run on
 * their screen. In a pipe, under --json and over MCP the block keeps the agent's wait_command.
 */
export function humanLines(h: Human, person = false, next?: readonly Next[], narrow?: { width: number; page?: string; singleRun?: boolean }, io?: Io): string[] {
  const lines = actionLines(h, person, next, narrow, io);
  if (h.action !== "start_run" && !(h.action === "pay" && h.say.startsWith(BEFORE_START))) return lines;
  const width = narrow?.width ?? terminalWidth(io?.tty?.out ? io.tty.outColumns : undefined);
  return [fitHint(BEFORE_START, width), ...(h.action === "start_run" ? [fitHint(DASHBOARD_FUNDS, width)] : []), ...lines];
}

function actionLines(h: Human, person: boolean, next?: readonly Next[], narrow?: { width: number; page?: string; singleRun?: boolean }, io?: Io): string[] {
  // A terminal's sign-in: its own block (approveLines), then the command that waits for it.
  if (h.action === "approve_terminal") return [...approveLines(h.link, h.code), `Then run: ${humanWaitLine(h.wait_command, io)}`];
  // The person's own line follows the run on their screen (--watch, not an MCP flag, so the step has no tool form).
  // Rendering happens after the command returns. Use the same typed selection as the wait.
  const wait = next?.find(n => n.tool === "rightnow_run" && n.arguments.id === h.run)?.arguments;
  const workspace = typeof wait?.workspace === "string" && SLUG.test(wait.workspace) ? wait.workspace : undefined;
  const run = person && h.action === "pay" && h.run !== undefined
    ? humanWaitLine(nextLine(nextStep(["run"], { name: "id", value: h.run }, {
      watch: true, workspace, "workspace-id": checkedWorkspaceId(wait?.["workspace-id"]),
      "run-page-sha256": checkedRunPageHash(wait?.["run-page-sha256"]),
      revision: resolvedRevision(wait?.revision),
      "run-model-sha256": checkedRunModelHash(wait?.["run-model-sha256"]),
      "run-settings": checkedRunSettings(wait?.["run-settings"]),
    }), true), io)
    : humanWaitLine(h.wait_command, h.action === "pay" || h.action === "end_run" ? io : undefined);
  // No code yet: the error's own hint already says to run the sign-in, which prints the code and the page to approve
  // it on. Under --json the block stays, for the agent to show the person.
  if (h.action === "sign_in" && !h.code) return [];
  const step = h.action === "pay" && h.say.startsWith(LOCK_SAY_HEAD) ? "check kit access on the run page. Do not pay again."
    : h.action === "pay" && h.say.startsWith(CHECK_KIT_HEAD) ? "check kit access on the run page."
    : h.action === "pay" && h.say.startsWith(START_SAY_HEAD) ? "press Start on the run page. Your credit covers this run."
    : h.action === "pay" && h.say.startsWith(KIT_SAY_HEAD) ? "buy the kit on the run's page."
    : h.action === "pay" && h.say.startsWith(FUNDS_SAY_HEAD) ? "ask the workspace owner to add funds in the console."
    : HUMAN_WORDS[h.action];
  const repeated = person && h.action === "pay" && h.link === narrow?.page && !/[?#]/.test(h.link);
  const label = `${marks().wait} Your step: `;
  let owner = label + step;
  if (repeated && narrow && owner.length > narrow.width) {
    if (h.say.startsWith(START_SAY_HEAD)) owner = label + "press Start.\n  Your credit covers this run.";
    else if (step === HUMAN_WORDS.pay) owner = label + "pay on that page.";
  }
  const lines = [owner, ...(repeated ? [] : [`  Open: ${h.link}`]), ...(h.code ? [`  Code: ${h.code}`] : [])];
  if (person && h.action === "pay" && narrow?.singleRun) {
    // Keep this command on a logical line of its own, including the entire page check.
    return [fitHint(owner, narrow.width), ...lines.slice(1), "  Then run:", run];
  }
  if (h.action === "start_run") {
    const follow = next?.[0];
    // An identity check must come before the browser action. Its plain output omits the API ID.
    if (follow?.tool === "rightnow_whoami") return [`  Then run: ${nextLine(follow, true)}`, ...lines];
    if (follow?.tool === "rightnow_optimize" && follow.arguments.wait === true) {
      return [`${marks().wait} Review At most and the terms on this page.`, "  Press Start once. Skip if pressed.",
        ...lines.slice(1), "  Then run this to follow it.", "  It places no order.", "Next: " + humanWaitLine(h.wait_command, io)];
    }
  }
  return h.action === "start_run" && !run ? lines : [...lines, `  Then run: ${run}`];
}

/**
 * A terminal's sign-in as a person reads it: the step on one line, then the page, the code when there is one and who
 * approves it, then `more` (until when a code works, what to do instead). A code is approved on the page it names, by
 * the workspace owner, in a browser signed in to RightNow on any computer (the machine with the code may have none): no
 * line tells a person to forward the page or the code. An owner already signed in authorizes in one press.
 * A browser sign-in is one press of Authorize, on this computer, in the browser where the person uses RightNow (the page
 * returns to this machine).
 */
export function approveLines(link: string, code?: string | null, more: readonly (readonly [string, string | null | undefined])[] = []): string[] {
  const m = marks();
  return code
    ? [`${m.wait} ${HUMAN_WORDS.approve_terminal}`, ...rows([["Open", link], ["Code", code], ["Who", "the workspace owner, in any browser signed in to RightNow"], ...more])]
    : [`${m.wait} Press Authorize in your browser to sign in this terminal`, ...rows([["Link", link], ["Where", "this computer, in the browser where you use RightNow"], ["Who", "the workspace owner"], ...more])];
}

/** The longest one MCP tool call waits for something to move: under the 60 s a client commonly waits for one call. */
export const MCP_CALL_WAIT_S = 50;

export interface Result {
  command: string;
  data: unknown;
  /** The human text. When absent, the data is printed as indented JSON. */
  text?: string;
  /** A step only a person can take, printed beside data under --json (and over MCP), and after the text in a terminal. */
  human?: Human;
  /** The validated page already shown for a run payment or Start covered by credit. Terminal layout only. */
  shownOrderPage?: string;
  /** What to run next, printed beside data under --json (and over MCP). */
  next?: Next[];
  /** Lines a person reads after the human block, in a terminal only: never in --json or over MCP. */
  tail?: string[];
  /**
   * A successful read may still need the caller to stop. The CLI and MCP report
   * the same numeric exit (default 0) while ok stays true.
   */
  exit?: ExitName;
  /** What that exit says here, where exitMeans has no true sentence for it. */
  exitMeans?: string;
}

/** A progress event: the CLI's own fixed words and numbers, never a program's output or a sentence a server wrote. */
export type AgentEvent = { event: string } & Record<string, unknown>;

export interface Io {
  out: (s: string) => void;
  /** A redirected watch must deliver the previous lines before polling again. */
  watchDrain?: () => Promise<boolean>;
  /** Redirected human log follower only. A false result ends the reader before another fetch. */
  logPage?: (page: string) => Promise<boolean>;
  err: (s: string) => void;
  json: boolean;
  /** Stops a long step from outside (an MCP cancel): it ends as if the person pressed Ctrl-C. */
  signal?: AbortSignal;
  /** Local interruption state, never an argument. An ID is recorded only from an acknowledged submission. */
  order?: "preparing" | "submitting" | "rate_limited" | "registering" | "checking" | { id: string; state?: string; scope?: RunScope };
  /** Takes the progress events instead of stderr (the MCP server turns them into progress notifications). */
  onEvent?: (e: AgentEvent) => void;
  /** The most seconds one call may wait for something to move. Set by the MCP server in code, never by an argument. */
  waitCapS?: number;
  /**
   * Which entry point runs the command, set by that entry point in code and never read from the environment: "shell" is
   * src/main.ts (a command the person's own shell ran, through their own permission prompt), "mcp" is the MCP server.
   * Anything that changes the machine beyond a kit step (deploy --start) needs "shell". Unset reads as not a shell.
   */
  entry?: "shell" | "mcp";
  /** Only set by the MCP session that owns an approved standalone warm-up. */
  sessionWarm?: true;
  /** Whether stdout and stderr are terminals (set by src/main.ts): colour is drawn only on one (core/style.ts). */
  tty?: { out: boolean; err: boolean; outColumns?: number; errColumns?: number };
  /**
   * Whether this machine can serve a kit (core/agent.ts servesKits), set by the entry point from the machine itself. A
   * run whose kit is ready names its pull here, else the deploy for the Linux machine with the GPUs. Unset reads as yes.
   */
  servesKits?: boolean;
}

/** A narrower terminal takes precedence over the usual 80-column layout. */
export function terminalWidth(columns?: number): number {
  return columns && Number.isInteger(columns) && columns > 2 ? Math.min(80, columns) : 80;
}

export function processIo(json: boolean): Io {
  // Help and completion need no device lookup. Check once if a run needs a kit destination.
  let canServe: boolean | undefined;
  return {
    out: (s) => process.stdout.write(s.endsWith("\n") ? s : s + "\n"),
    err: (s) => writeProgress(s.endsWith("\n") ? s : s + "\n"),
    json,
    entry: "shell",
    tty: {
      out: process.stdout.isTTY === true, err: process.stderr.isTTY === true,
      get outColumns() { return process.stdout.columns; },
      get errColumns() { return process.stderr.columns; },
    },
    get servesKits() { return canServe ??= servesKits(); },
  };
}

/** A progress event: to io.onEvent when set, else one JSON line on stderr under --json, else nothing. */
export function event(io: Io, e: AgentEvent): void {
  if (io.onEvent) io.onEvent(e);
  else if (io.json) io.err(JSON.stringify(e));
}

/** A word left for someone to fill in (<run id>, <model folder>, <folder of revision 0a1b...>): a step that holds one cannot run as it is. */
const PLACEHOLDER = /^<[a-z][a-z0-9 ]*>$/;

/** Whether a step runs as it is: no argv word and no string argument is a placeholder still to fill in. */
export function runnable(n: Next): boolean {
  return !n.argv.some((w) => PLACEHOLDER.test(w)) && !Object.values(n.arguments).some((v) => typeof v === "string" && PLACEHOLDER.test(v));
}

/**
 * The steps an agent may run as they are, for `next` under --json and over MCP. A step with a placeholder stays in the
 * person's text only, where the command built it. No step left: no `next` at all.
 */
function nextMember(steps: Next[] | undefined): { next?: Next[] } {
  const ready = steps?.filter(runnable) ?? [];
  return ready.length ? { next: ready } : {};
}

const resultExit = (r: Result) => EXIT[r.exit ?? "ok"];

/** Where a run's own outcome decides the exit, that is what it says (remote.ts OUTCOMES). */
const OUTCOME_MEANS: Readonly<Record<string, string>> = {
  no_gain: "The run ended without a confirmed gain. This command did not fail.",
  failed: "The run failed. This command did not.",
  payment: "The run waits for a payment. Nothing failed.",
  timeout: "Still waiting. Nothing failed.",
  ended: "The run has ended. This command did not fail.",
  still: "Nothing more is known of the run. This command did not fail.",
  stopped: "The wait was stopped, not the run. Nothing failed.",
  review: "The run waits for its owner. Nothing failed.",
  question: "The run waits for an answer to its question. Nothing failed.",
};
const EXIT_MEANS: Readonly<Partial<Record<ExitName, string>>> = {
  refused: "The answer is no, or it needs a review first. This command did not fail.",
  payment: "It waits for a payment. Nothing failed.",
  network: "There is no final answer yet, and data says what is known. This command did not fail.",
  machine: "This machine cannot do it, and data says why. This command did not fail.",
  ended: "It has ended, or nothing more is known. This command did not fail.",
  stopped: "It was stopped. Nothing failed.",
};
/**
 * An agent's shell calls every exit but 0 a failed command. Beside ok true it is an answer, and scripts rest on its number:
 * so one sentence says what it is.
 */
function exitMeans(r: Result): { exit_means?: string } {
  if ((r.exit ?? "ok") === "ok") return {};
  const d = r.data as { outcome?: unknown; start_state?: unknown } | null;
  const outcome = r.command === "run" ? d?.outcome ?? (r.exit === "stopped" ? "stopped" : null) : d?.start_state === "pending" ? "timeout" : null;
  return { exit_means: r.exitMeans ?? (typeof outcome === "string" && Object.hasOwn(OUTCOME_MEANS, outcome) ? OUTCOME_MEANS[outcome] : undefined)
    ?? EXIT_MEANS[r.exit!] ?? "One part of it did not work, and data says which. The rest did." };
}

/** A result as one JSON document: what --json prints, and what an MCP tool call returns. */
export function resultBody(r: Result): Record<string, unknown> {
  const untrusted = untrustedPaths({ data: r.data });
  return { ok: true, command: r.command, schema: RESULT_SCHEMA, exit: resultExit(r), ...exitMeans(r), data: r.data,
    ...(untrusted.length ? { untrusted } : {}), ...(r.human ? { human: r.human } : {}), ...nextMember(r.next) };
}

/** A failure as one JSON document: what --json prints, and what an MCP tool call returns. */
export function errorBody(command: string, e: CliError, options?: { retry?: false }): Record<string, unknown> {
  // After a confirmed submission only the scoped run read can be repeated.
  const recorded = command === "optimize" && typeof e.data?.order_id === "string";
  const uncertain = e.data?.start_unconfirmed === true || e.data?.post_unconfirmed === true;
  // The next read is safe. Repeating the caller could send a different check or switch kits.
  const report = (e.exit === "network" || e.code === "kit_busy") &&
    e.next?.some(n => n.tool === "rightnow_kit_verify" && n.arguments.last === true);
  // Repeating login after an error can start a new page or code. Only a
  // pending sign-in offers a wait.
  const safe = command !== "login" && options?.retry !== false && !blocksRetry(e) &&
    retrySafe(e.code) && !recorded && !uncertain && !report;
  const error = { code: e.code, message: e.message, hint: e.hint ?? null, exit: EXIT[e.exit], retry_safe: safe, ...(e.data ? { data: e.data } : {}) };
  const untrusted = untrustedPaths({ error: { data: e.data } });
  return { ok: false, command, schema: RESULT_SCHEMA, exit: error.exit, error,
    ...(untrusted.length ? { untrusted } : {}), ...(e.human ? { human: e.human } : {}), ...nextMember(e.next) };
}

export function emit(io: Io, r: Result): number {
  if (io.json) io.out(JSON.stringify(resultBody(r)));
  else {
    const tty = io.tty?.out === true;
    const singleRun = tty && r.command === "run";
    // A wait can outlast the visible page. Keep that link and separate the command from its label.
    const owner = singleRun && r.human?.action === "pay";
    const width = tty && (owner || r.shownOrderPage) ? terminalWidth(io.tty?.outColumns) : 80;
    const narrow = owner || ((width < 80 || singleRun) && r.shownOrderPage) ? { width, page: r.shownOrderPage, singleRun } : undefined;
    const text = [r.text ?? JSON.stringify(r.data, null, 2), ...(r.human ? humanLines(r.human, tty, r.next, narrow, io) : []), ...(r.tail ?? [])].join("\n");
    const help = r.command === "help" || (r.command === "mcp" && text.startsWith("Usage:"));
    io.out(help ? paintHelp(text, colourOn(tty)) : paintLines(text, colourOn(tty)));
  }
  return resultExit(r);
}

/** Words only an agent reads: a hint that still holds one after personHint's rewording speaks to an agent. */
const AGENT_WORDS = /\b(?:data|human|error|next)\.[a-z_]|\bthe person\b|--json\b/;
const KIT_PREVIEW = /\bkit (?:serve|rollback)\b/;

/**
 * An error's hint as a person reads it in a terminal, one line or a few. Under --json and over MCP the hint stays as
 * the agent reads it: everything here is the person's text only.
 *
 * - A line written for the person where the error was made (an own `person` member, as main.ts notACommand sets it)
 *   comes first. errorBody never prints it.
 * - The hints of an unknown flag (core/args.ts only) and of a missing argument (commands.ts withUsage) become the flags
 *   and the one line, then `Try: rightnow <command> --help`. A line that is only the command itself is left out.
 * - not_in_catalog says what RightNow takes for that field, from the CLI's own error.data. A malformed RIGHTNOW_TOKEN
 *   says to unset it. A run id hint names rightnow runs, a withdraw or a stop refused names where the run stands, and
 *   a kit pull of a run with no kit names where to see why.
 * - Outside quoted words, drop the agent's --json (except in a kit preview), markdown backticks and a parenthesis naming data.*. Its last sentence, when
 *   it has one, names the support page (core/errors.ts reportTo) after the step. A hint that still speaks to an agent (it names data.*,
 *   human.* or the person), or names a file of this repository, gives way to the code's own sentence for a person
 *   (core/codes.ts, say). An error with no hint gets that sentence too, so every code says what to do next. A
 *   semicolon in a hint becomes a full stop.
 * - A line longer than 78 wraps at spaces, so with emitError's two spaces in it stays within 80 columns (fitHint).
 */
export function personHint(e: CliError, command?: string, limit = HINT_WIDTH): string {
  return fitHint(personWords(e, command, limit), limit);
}

/** The widest line of a hint: emitError prints each line two spaces in, so a hint stays within 80 columns. */
const HINT_WIDTH = 78;

/** Words that follow a command in a sentence and are never one of its words or a flag's value ("--new to sign in"). */
const PLAIN_WORDS = new Set(
  "a again an and anyway as at be before but can cannot does first for from has if in instead into is it its may meanwhile must not now on once or so than that the then this to until was when will with".split(" "),
);

/** The lines of other programs a hint may hold, each copied whole from one line. */
const OTHER_LINES = new Set(["docker pull", "pip install", "hf download"]);

// Keep the quoted arguments written by commandLine intact, including doubled PowerShell
// quotes and POSIX apostrophes. Only the even parts contain prose or unquoted flags.
function hintParts(line: string): string[] {
  return line.includes("rightnow")
    ? line.split(/(?<![^ `])((?:"[^"]*"|'(?:[^']|''|'\\'')*')[.,;:!?)]*)(?=[ `]|$)/)
    : [line];
}

/**
 * A hint's words, grouped into the pieces a line may break between. A URL has no space, so it is one piece. A command
 * is one piece too: rightnow (or a path that ends in it) with the NAME=value words before it, its command words, its
 * arguments, its flags and their values, so a person copies it whole from one line. It ends at the first word that
 * ends a clause (a comma or a full stop), or at the first plain word that is none of those. Two rightnow commands joined
 * by && are one line to copy, so one piece.
 */
function hintPieces(text: string): string[] {
  const words = hintParts(text).flatMap((part, i) => i % 2 ? [part] : part.split(" ").filter(Boolean));
  const bare = (w: string) => w.replace(/^[("'`]+/, "").replace(/[.,;:!?)"'`]+$/, "");
  const endsClause = (w: string) => /[.,;:!?)]$/.test(w);
  const isCli = (w: string | undefined) => w !== undefined && /(?:^rightnow(?:\.exe)?|[\\/]rightnow[^\\/]*)$/.test(bare(w));
  const pieces: string[] = [];
  for (let i = 0; i < words.length; i++) {
    // A line of another program a hint gives (kit/engine.ts, kit/weights.ts): its argument, then each flag with its value.
    if (OTHER_LINES.has(`${bare(words[i]!)} ${words[i + 1]}`)) {
      let end = i + 2;
      while (/^--[a-z]/.test(words[end + 1] ?? "")) end += 2;
      pieces.push(words.slice(i, end + 1).join(" "));
      i = end;
      continue;
    }
    if (!isCli(words[i])) {
      pieces.push(words[i]!);
      continue;
    }
    const env: string[] = [];
    if (pieces.at(-1) === "&" && words[i]!.startsWith("'")) env.push(pieces.pop()!);
    while (pieces.length > 0 && /^[A-Z_][A-Z0-9_]*=\S*$/.test(pieces.at(-1)!)) env.unshift(pieces.pop()!);
    let end = i;
    let named = 0;
    let flagged = false;
    let value = false;
    for (let j = i + 1; j < words.length && !endsClause(words[end]!); j++) {
      const w = bare(words[j]!);
      if (w === "&&" && isCli(words[j + 1])) {
        [end, j, named, flagged, value] = [j + 1, j + 1, 0, false, false];
        continue;
      }
      const close = w.startsWith("<") && !w.includes(">") ? words.findIndex((x, k) => k > j && x.includes(">")) : -1;
      if (close !== -1) {
        // A placeholder of several words, such as <kit folder>.
        [end, j, value] = [close, close, false];
      } else if (j === i + 1 && w === "--json") {
        // The global option can precede a preview. Keep both command words with it.
        end = j;
      } else if (/^["']/.test(words[j]!)) {
        [end, value] = [j, false];
      } else if (/^--?[a-z]/.test(w)) {
        [end, flagged, value] = [j, true, !w.includes("=")];
      } else if ((value && (words[j - 1] === "--workspace" || words[j - 1] === "--workspace-id")) ||
          (j === i + 2 && words[i + 1] === "run" && words[j + 1] === "--workspace-id")) {
        // A scoped read may use an ordinary word as its ID or slug. Copy the entire command.
        [end, value] = [j, false];
      } else if (/[\\/_=<>:@\d]|\w\.\w/.test(w) || (value && !PLAIN_WORDS.has(w))) {
        // A path, an id, a number or a flag's value.
        [end, value] = [j, false];
      } else if (!flagged && named < 2 && /^[a-z][a-z-]*$/.test(w) && !PLAIN_WORDS.has(w)) {
        // A command word: kit pull, trace import.
        [end, named] = [j, named + 1];
      } else break;
    }
    pieces.push([...env, ...words.slice(i, end + 1)].join(" "));
    i = end;
  }
  return pieces;
}

/** A piece that ends a sentence, and one that ends a clause (a comma, a colon, a closing parenthesis). */
const SENTENCE_END = /[.!?]\)?$/;
const CLAUSE_END = /[.!?,;:)]$/;

/**
 * A hint within the available columns as emitError prints it. A line that fits stays as it is. A longer line wraps at the
 * spaces between its pieces (hintPieces), every line at the same indent as the first, in the fewest lines, breaking
 * where a reader pauses: after a sentence, else after a clause outside any parenthesis, else evenly, so no line is left
 * with one word. A clause ends a line only when that line holds a third of the width or more: a comma in a list ("time,
 * input_tokens and output_tokens") is no pause. A piece longer than a line (a long URL) stands on a line of its own.
 */
export function fitHint(text: string, limit: number): string {
  return text
    .split("\n")
    .flatMap((line) => {
      if (line.length <= limit) return [line];
      const indent = /^ */.exec(line)![0];
      const width = Math.max(1, limit - indent.length);
      const fill = (ps: readonly string[], w: number): string[] => {
        const lines: string[] = [];
        for (const p of ps) {
          const last = lines.at(-1);
          if (last !== undefined && last.length + 1 + p.length <= w) lines[lines.length - 1] = `${last} ${p}`;
          else lines.push(p);
        }
        return lines;
      };
      // The narrowest fill that takes no more lines than the full width does.
      const even = (ps: readonly string[]): string[] => {
        const n = fill(ps, width).length;
        for (let w = Math.ceil(ps.join(" ").length / n); w < width; w++) {
          const lines = fill(ps, w);
          if (lines.length === n) return lines;
        }
        return fill(ps, width);
      };
      /**
       * Whole parts share a line while they fit. A part ends at a piece that matches ends, outside any parenthesis, and with
       * clauses also before a parenthesis opens. A part longer than a line is laid out by inner. With clauses, null when a
       * line would end at a clause while shorter than a third of the width.
       */
      const byParts = (ps: readonly string[], ends: RegExp, inner: (ps: readonly string[]) => string[], clauses: boolean): string[] | null => {
        const parts: string[][] = [];
        let depth = 0;
        let cut = true;
        for (const p of ps) {
          if (cut || (clauses && depth === 0 && p.startsWith("("))) parts.push([p]);
          else parts.at(-1)!.push(p);
          depth = Math.max(0, depth + (p.match(/\(/g)?.length ?? 0) - (p.match(/\)/g)?.length ?? 0));
          cut = depth === 0 && ends.test(p);
        }
        const lines: string[] = [];
        let open = false;
        for (const part of parts) {
          const whole = part.join(" ");
          if (open && lines.at(-1)!.length + 1 + whole.length <= width) {
            lines[lines.length - 1] += ` ${whole}`;
            continue;
          }
          const last = lines.at(-1);
          if (clauses && open && last!.length < width / 3 && !SENTENCE_END.test(last!)) return null;
          if (whole.length > width) {
            lines.push(...inner(part));
            open = false;
          } else {
            lines.push(whole);
            open = true;
          }
        }
        return lines;
      };
      const byClause = (ps: readonly string[]) => byParts(ps, CLAUSE_END, even, true) ?? even(ps);
      const pieces = hintPieces(line.slice(indent.length));
      const evenly = even(pieces);
      const fewest = [byParts(pieces, SENTENCE_END, byClause, false)!, byClause(pieces)].find((l) => l.length <= evenly.length) ?? evenly;
      return fewest.map((l) => indent + l);
    })
    .join("\n");
}

/** The hint's words for a person, before fitHint wraps them (personHint). */
function personWords(e: CliError, command: string | undefined, limit: number): string {
  const own = (e as CliError & { person?: unknown }).person;
  if (typeof own === "string" && own !== "") return own;
  const show = (example: string) => helpExample(example, process.stderr.isTTY === true);
  const help = command !== undefined && command !== "help" && /^[a-z]+( [a-z]+)?$/.test(command) ? "Try: " + show("rightnow " + command + " --help") : null;
  const withHelp = (lines: string[]) => [...lines, ...(help ? [help] : [])].join("\n");
  // A malformed RIGHTNOW_TOKEN is fixed in the environment, not in the command's flags (auth/session.ts current()).
  if (e.code === "usage" && e.message === "RIGHTNOW_TOKEN is not a token.") return "Unset RIGHTNOW_TOKEN, or set a current one.";
  if (!e.hint) return e.code === "usage" && help ? help : ERRORS[e.code].say;
  if (e.hint === "This command takes no flags but --json.") return withHelp(["This command takes no flags."]);
  const flags = /^Flags of this command: (.+)\.$/.exec(e.hint);
  if (flags) {
    // A long list wraps with its names under the first one.
    const names = flags[1]!.split(", ").filter((x) => x !== "--json");
    const lines: string[] = [];
    let line = "Flags:";
    names.forEach((f, i) => {
      const piece = ` ${f}${i < names.length - 1 ? "," : ""}`;
      if (line !== "Flags:" && line.length + piece.length > limit - 2) {
        lines.push(line);
        line = `      ${piece}`;
      } else line += piece;
    });
    return withHelp([...lines, line]);
  }
  const like = /^(?:Like this: (.+)\. )?All its flags: (rightnow .+) --help\.$/.exec(e.hint);
  if (like) {
    const example = like[1] && KIT_PREVIEW.test(like[1]) ? like[1] : like[1]?.replace(/ --json$/, "");
    return [...(example === undefined || example === like[2] ? [] : ["Like this: " + show(example)]), "Try: " + show(like[2] + " --help")].join("\n");
  }
  if (e.code === "not_in_catalog") {
    const { field, offered: raw } = e.data ?? {};
    const offered: string[] = Array.isArray(raw) ? raw.filter((v) => typeof v === "string" || typeof v === "number").map(String) : [];
    if (typeof field !== "string" || offered.length === 0) return ERRORS.not_in_catalog.say;
    const list = offered.length === 1 ? offered[0] : `${offered.slice(0, -1).join(", ")} or ${offered.at(-1)}`;
    return `It takes --${field} ${list}. Nothing was asked.`;
  }
  let agentOnly = false;
  const text = e.hint.split("\n").map(line => {
    if (line === CLAUDE_PLAN_PREVIEW) return show(line);
    const parts = hintParts(line);
    // Dropping --json from serve or rollback could start the engine when pasted.
    const preview = parts.some((part, i) => i % 2 === 0 && KIT_PREVIEW.test(part));
    return parts.map((part, i) => {
      if (i % 2) return part;
      const cleaned = part.replace(/`/g, "").replace(/ \([^()]*\b(?:data|human|error|next)\.[a-z_][^()]*\)/g, "")
        .replace(/; ([a-z])/g, (_, c: string) => `. ${c.toUpperCase()}`);
      const words = cleaned.replace(/ --json\b/g, "");
      if (AGENT_WORDS.test(words) || /\bcontracts\//.test(words)) agentOnly = true;
      return preview ? cleaned : words;
    }).join("");
  }).join("\n");
  const plain = text
    .replace(/^Nothing (?:changed|was sent)\. Show the person the (?:order|run)'s state: (rightnow run \S+)\.$/, "See where it stands: $1")
    .replace(/^Nothing was downloaded\. Show the person data\.state from (rightnow run \S+)\.$/, "See why: $1")
    .replace(/^Run rightnow runs for your runs\.$/, "Find it with: rightnow runs")
    .replace(/^Check the run id: rightnow runs lists yours\.$/, "Find your runs with: rightnow runs");
  if (plain === "Find it with: rightnow runs" || plain === "Find your runs with: rightnow runs") {
    return plain.replace("rightnow runs", () => show("rightnow runs"));
  }
  if (agentOnly && plain === text) {
    // A trace refused at one row says so: the rest of the file was read.
    return e.code === "trace_invalid" && /^Row \d+:/.test(e.message) ? ERRORS.trace_invalid.say.replace(/the file\.$/, "that row.") : ERRORS[e.code].say;
  }
  return plain;
}

export function emitError(io: Io, command: string, e: CliError): number {
  if (io.json) {
    io.out(JSON.stringify(errorBody(command, e)));
  } else {
    const width = terminalWidth(io.tty?.err ? io.tty.errColumns : undefined) - 2;
    // Stop and Withdraw hand over the page. On a terminal, give one reason and one
    // action. Keep the editor-specific explanation when it prevented a withdrawal.
    const end = io.tty?.out && io.tty.err && e.code === "end_needs_person" && e.human?.action === "end_run" &&
      (command === "stop" || command === "withdraw") ? e.human : undefined;
    const message = (end && "person" in e && typeof e.person === "string" ? e.person : e.message).replace(/`/g, "");
    const title = end || width < HINT_WIDTH ? fitHint(message, width).replaceAll("\n", "\n  ") : message;
    io.err(paintLines(`${marks().failed} ${title}`, colourOn(io.tty?.err === true)));
    if (end) {
      const action = command === "stop" ? "To end it now, press Stop run." : "To prevent it from starting, press Withdraw.";
      const instruction = action.length > width ? action.replace(", ", ",\n") : action;
      const charge = command === "stop" ? " Review any charge before deciding." : "";
      const notice = fitHint(`Confirm workspace and run ID.${charge}\n${instruction} This cannot be undone.`, width);
      // Keep each copyable value intact, on its own line when the label would crowd it.
      const row = (label: string, value: string) => `  ${label}${label.length + 1 + value.length <= width ? " " : "\n"}${value}`;
      const lines = [`${marks().wait} ${notice.replaceAll("\n", "\n  ")}`, row("Open:", end.link), row("Then run:", humanWaitLine(end.wait_command, io))];
      io.err(paintLines(lines.join("\n"), colourOn(true)));
      return EXIT[e.exit];
    }
    const workspace = e.data?.workspace as { name?: unknown } | undefined;
    if (e.code === "not_found" && typeof workspace?.name === "string" && workspace.name !== "") {
      io.err(`  Workspace   ${JSON.stringify(workspace.name)}`);
    }
    io.err(personHint(e, command, width).split("\n").map((l) => width < HINT_WIDTH && l.length > width ? l : `  ${l}`).join("\n"));
    const person = e.human ? humanLines(e.human, io.tty?.out === true, e.next, undefined, io) : [];
    if (command === "stop" && e.human?.action === "end_run") person.unshift("  Confirm workspace and run ID. Review any charge before deciding.");
    if (person.length) io.err(paintLines(person.join("\n"), colourOn(io.tty?.err === true)));
  }
  return EXIT[e.exit];
}

/**
 * A word every shell a line is written for reads bare, as it is: POSIX shells, PowerShell 5.1 and later, and cmd (a
 * comma and = included, measured in each).
 */
const PLAIN_WORD = /^[A-Za-z0-9_./=:,+-]+$/;

/** A word as a POSIX shell reads it: plain when it can be, else in single quotes. */
export function shellQuote(w: string): string {
  return PLAIN_WORD.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`;
}

/**
 * The shell a printed line is written for. posix: Linux and macOS. On Windows, git-bash when this CLI runs under Git
 * Bash (it sets MSYSTEM, as installExample reads it; a coding agent's shell tool can be one), else windows: PowerShell
 * and cmd, where a person types.
 */
export type LineShell = "posix" | "git-bash" | "windows";

export function lineShell(platform: string = process.platform, env: Record<string, string | undefined> = process.env): LineShell {
  if (platform !== "win32") return "posix";
  return env.MSYSTEM ? "git-bash" : "windows";
}

/** A word in PowerShell's single quotes: nothing in it is read, and each quote mark PowerShell takes as one is doubled. */
const psQuote = (w: string): string => `'${w.replace(/['\u2018\u2019\u201A\u201B]/g, "$&$&")}'`;

/**
 * A word PowerShell, cmd and Git Bash all read the same in double quotes: no $ or ` (PowerShell and Git Bash), no %
 * (cmd), no ! (Git Bash), no quote mark, no line break, no two backslashes in a row and none before the closing quote.
 */
const DOUBLE_SAFE = /^(?!.*\\\\)[^"$`%!\r\n\u201C\u201D\u201E]*[^"$`%!\r\n\u201C\u201D\u201E\\]$/;

/** A folder under ~ that Windows' shells hand on as typed: rightnow reads ~ itself (core/files.ts), as Git Bash would. */
const HOME_WORD = /^~\/[A-Za-z0-9_./=:,+-]*$/;

/** A word of a windows line after the binary: bare when it can be, else in double quotes all three read, else PowerShell's. */
const windowsWord = (w: string): string => (PLAIN_WORD.test(w) || HOME_WORD.test(w) ? w : DOUBLE_SAFE.test(w) ? `"${w}"` : psQuote(w));

/**
 * Format a line for the current shell. Show a name for each missing argument
 * in a suggestion. A literal label or path still needs quoting.
 *
 * - posix: each word plain, or in POSIX single quotes.
 * - On Windows the binary's own path (a drive path) is written with forward slashes. Bare when it then needs no quotes:
 *   PowerShell, cmd and Git Bash all run that. git-bash quotes the rest as POSIX does.
 * - windows: a binary path that needs quotes is PowerShell's `& '<path>'`, as the Windows installer prints it: PowerShell
 *   runs a quoted path only after &, and cmd takes no single quotes. Every other word is bare, or in double quotes when
 *   all three shells read it the same so, else in PowerShell's single quotes.
 *
 * next[].argv is never changed: a program starts it with no shell.
 */
export function commandLine(argv: readonly string[], shell: LineShell = lineShell()): string {
  return argv
    .map((w, i) => {
      // Leave the original marker in Next so runnable() still excludes the
      // incomplete action from both JSON and MCP. Never print a redirection.
      if (PLACEHOLDER.test(w)) {
        const command = argv[1], flag = argv[i - 1];
        if ((command === "deploy" || command === "kit") && flag === "--port" && w === "<free port>") return "FREE_PORT";
        if ((command === "kit" || command === "deploy" || command === "update") && flag === "--model" &&
            (w === "<model folder>" || /^<folder of revision [0-9a-f]{40}>$/.test(w))) return "MODEL_DIR";
      }
      if (shell === "posix") return shellQuote(w);
      if (i === 0) {
        const bin = /^[A-Za-z]:\\/.test(w) ? w.replace(/\\/g, "/") : w;
        if (PLAIN_WORD.test(bin)) return bin;
        return shell === "git-bash" ? shellQuote(bin) : `& ${psQuote(w)}`;
      }
      return shell === "git-bash" ? shellQuote(w) : windowsWord(w);
    })
    .join(" ");
}

/**
 * The step that clears an environment variable in this shell: unset in a POSIX shell, Remove-Item in PowerShell and set
 * in cmd.
 */
export function unsetLine(name: string, shell: LineShell = lineShell()): string {
  return shell === "windows" ? `Remove-Item Env:${name} (in PowerShell; in cmd: set ${name}=)` : `unset ${name}`;
}

/** Keep npm's launcher for package binaries, including aliases and temporary npx copies.
 * A separate installation can live deeper inside a dependency's project. */
export function selfBin(execPath: string = process.execPath): string {
  const parts = execPath.split(/[\\/]/);
  const name = parts.at(-1) ?? "";
  if (!name.startsWith("rightnow")) return "rightnow";
  const root = parts.lastIndexOf("node_modules");
  if (root < 0) return execPath;

  // Keep direct package paths and shims on the launcher. It resolves bin/rightnow
  // even when the package has an alias or is linked into a different store.
  const packageEnd = root + (parts[root + 1]?.startsWith("@") ? 2 : 1);
  if (parts.length - 2 <= packageEnd || /^\.?bin$/i.test(parts.at(-2) ?? "")) return "rightnow";
  return /^(?:\/|[A-Za-z]:[\\/])/.test(execPath) && /^rightnow(?:\.exe)?$/.test(name) ? execPath : "rightnow";
}

/**
 * The command line that runs this same CLI again, for a process it starts (a detached verify): the binary itself when
 * this is the compiled binary (its script lives in Bun's own file system), else this runtime with this script. On Linux
 * the binary is /proc/self/exe, the image this process runs: the one the npm launcher checked before this start, even
 * when the file at its path was replaced since (a package update, or a file changed by someone else). Its path could
 * name another binary by then, which nothing checked.
 */
export function selfArgv(platform: string = process.platform): string[] {
  const main = Bun.main;
  const compiled = main.startsWith("/$bunfs/") || main.includes("~BUN");
  if (!compiled) return [process.execPath, main];
  return [platform === "linux" ? "/proc/self/exe" : process.execPath];
}

/**
 * The MCP entry for an agent's host, its members in the installers' fixed order: this binary's absolute path when this
 * process is the installed binary, else `rightnow` (npm's command, whose launcher checks the binary's signature at every
 * start, and which outlives npx's cache). A host starts the entry with no shell. On Windows npm's `rightnow` is a .cmd
 * file, which such a start never finds, so cmd starts it there (/d: no AutoRun line of cmd's own reaches the server's
 * stdout). cmd looks in the folder it starts in before PATH, so a rightnow.cmd planted in a project the agent opens would
 * run in place of ours (and npm's shim then finds node the same way): NoDefaultCurrentDirectoryInExePath turns that off.
 */
export type McpEntry = { mcpServers: { rightnow: { command: string; args: string[]; env?: Record<string, string> } } };
export type McpMode = "full" | "version-only" | "plan-only" | "read-only" | "run-only";
export function mcpEntry(execPath: string = process.execPath, platform: string = process.platform, mode: McpMode = "full"): McpEntry {
  const bin = selfBin(execPath);
  const args = mode === "full" ? ["mcp"] : ["mcp", "--" + mode];
  if (platform === "win32" && bin === "rightnow") {
    return { mcpServers: { rightnow: { command: "cmd", args: ["/d", "/c", "rightnow", ...args], env: { NoDefaultCurrentDirectoryInExePath: "1" } } } };
  }
  return { mcpServers: { rightnow: { command: bin, args } } };
}

/** A next step for the command `words`: its argv (ending in --json) and the same MCP tool call. */
export function nextStep(words: readonly string[], pos: { name: string; value: string } | null, flags: Record<string, string | number | true | undefined> = {}): Next {
  const argv = [selfBin(), ...words];
  const args: Record<string, unknown> = {};
  if (pos) {
    argv.push(pos.value);
    args[pos.name] = pos.value;
  }
  if (pos?.name === "id") {
    const read = words.length === 1 && (words[0] === "run" || words[0] === "logs");
    const download = flags["no-send"] === true && ((words.length === 2 && words[0] === "kit" && words[1] === "pull") ||
      (words.length === 1 && words[0] === "deploy" && !flags["resume-kit"] && !flags.stop));
    // Only run reads accept the page and settings. A download keeps the workspace alone.
    if (read || download) flags = { ...flags, ...readFlags(pos.value, words[0] === "run") };
  }
  for (const [name, v] of Object.entries(flags)) {
    if (v === undefined) continue;
    if (v === true) argv.push(`--${name}`);
    else {
      // Only argv needs text. Keep opaque values such as -h, --help or -- attached to their option.
      const text = String(v);
      if (text.startsWith("-")) argv.push(`--${name}=${text}`);
      else argv.push(`--${name}`, text);
    }
    args[name] = v;
  }
  argv.push("--json");
  return { argv, tool: `rightnow_${words.join("_").replaceAll("-", "_")}`, arguments: args };
}

/** A next step as a person types it: its argv (without --json unless kept), written for this machine's shell (commandLine). */
export function nextLine(n: Next, keepJson = false, shell: LineShell = lineShell()): string {
  if (keepJson || n.argv.at(-1) !== "--json") return commandLine(n.argv, shell);
  const argv = n.argv.slice(0, -1);
  if (humanReadLine(n)) argv.push("--human");
  return commandLine(argv, shell);
}

/** A step for another machine than this one, as a person types it there: never by the path of the program here, and always as a POSIX shell reads it. */
export const awayLine = (n: Next, keepJson = false): string => nextLine({ ...n, argv: ["rightnow", ...n.argv.slice(1)] }, keepJson, "posix");

/** The same restricted command appears in setup help and the correction for a misplaced flag. */
export const CLAUDE_PLAN_PREVIEW = "rightnow mcp --config --plan-only --human";

/** Only static help examples with plain, unquoted words. Keep local paths out of redirected help.
 * Preserve explicit JSON lookups. Never change the output mode of a suggested service or account action. */
export function helpExample(example: string, terminal: boolean): string {
  const argv = example.split(" ");
  if (argv[0] !== "rightnow" || !argv.every(word => PLAIN_WORD.test(word))) return example;
  if (terminal) argv[0] = selfBin();
  const humanRead = argv.includes("--help") || /^(?:guide|whoami|doctor|check|runs?|logs|stop)$/.test(argv[1] ?? "") ||
    (argv[1] === "mcp" && argv.includes("--config")) ||
    example === "rightnow kit check KIT_DIR" ||
    example === "rightnow kit verify --last --model MODEL_DIR KIT_DIR" ||
    example === "rightnow setup --target claude --dry-run" ||
    /^rightnow setup(?: agent)? --target codex(?: --(?:dry-run|plan-only))?$/.test(example) ||
    example === "rightnow update --check --no-send --model MODEL_DIR KIT_DIR";
  if (humanRead && agentShell() && !argv.includes("--human") && !argv.includes("--json")) argv.push("--human");
  return commandLine(argv);
}

/** A plain table for people: columns padded, numbers right-aligned. */
export function table(head: readonly string[], rows: readonly (readonly (string | number | null)[])[]): string {
  const cells = [head.map(String), ...rows.map((r) => r.map((c) => (c === null ? "-" : typeof c === "number" ? fmt(c) : c)))];
  const widths = head.map((_, i) => Math.max(...cells.map((r) => (r[i] ?? "").length)));
  const numeric = head.map((_, i) => rows.every((r) => typeof r[i] === "number" || r[i] === null));
  return cells
    .map((r) => r.map((c, i) => (numeric[i] ? (c ?? "").padStart(widths[i]!) : (c ?? "").padEnd(widths[i]!))).join("  ").trimEnd())
    .join("\n");
}

export function fmt(n: number): string {
  if (!Number.isFinite(n)) return "-";
  if (Number.isInteger(n)) return n.toLocaleString("en-US");
  return Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2);
}
