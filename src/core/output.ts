import { realpathSync } from "node:fs";
import { CHECKED_TITLE, checkedOf, hasNo, type CheckedRow } from "../checked.ts";
import { activeProfile, localPreview, TAKES_PROFILE, typedProfile } from "../profiles/context.ts";
import { personsScreen, typedHere } from "./screen.ts";
import { jsonByItself, servesKits } from "./agent.ts";
import { ERRORS, INSTALL_BY_PERSON, retrySafe, SIGN_IN_HINT, SIGN_IN_NEXT } from "./codes.ts";
import { blocksRetry, CliError, EXIT, type ExitName } from "./errors.ts";
import { ownBill, typedInCode } from "./human.ts";
import { lastStartIn, lastStartWords, type LastSaid } from "./last-start.ts";
import { BREAKS, usd, type KitPayment } from "./money.ts";
import { writeProgress } from "./stderr.ts";
import { atOnce } from "./live.ts";
import { forTerminal, linksOn } from "./link.ts";
import { colourOn, marks, paintHelp, paintLines, rows } from "./style.ts";
import { untrustedPaths } from "./untrusted.ts";
import { checkedRunSettings, selectedFiles } from "./run-settings.ts";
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
  /** Only on a step for another machine than this one: that machine, in words. Here the step would be refused. */
  run_on?: string;
}

/** The steps only a person takes, as closed words. */
export const HUMAN_ACTIONS = ["approve_terminal", "sign_in", "pay", "end_run", "free_gpus", "start_run", "answer", "sign_model"] as const;
export type HumanAction = (typeof HUMAN_ACTIONS)[number];

/**
 * Actions that need an explicit reply get show_first and AfterPress. Login watches
 * for approval itself, so a pending page or code carries its continuation in next.
 * The optional background watch of a Start page is handled by watchesStart.
 */
export const SEEN_FIRST: Readonly<Record<HumanAction, string | null>> = {
  /** Login watches the page itself. Keep the wait in next. */
  approve_terminal: null,
  /** Nothing to open yet. Its line asks for the page or the code, and that answer shows it. */
  sign_in: null,
  /** The run's page: a payment, funds, Start, or a kit's access to check. */
  pay: "it is done",
  /** The run's page, where they end it. */
  end_run: "it is done",
  /** Its line is the same deploy again, for after their word. It waits for nobody. */
  free_gpus: null,
  /** The Start page, with the most the run can cost. */
  start_run: "they pressed Start",
  /** The question of the run. */
  answer: "they answered",
  /** The steps at the model's owner. */
  sign_model: "it is done",
};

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
  /** The page to open. Absent while there is none yet: a sign-in that has not begun. */
  link?: string;
  code?: string;
  /** One sentence for the person, shown word for word: what is theirs to do and where. The CLI's own words. */
  say: string;
  wait_command: string;
  /** The same step as the MCP tool call. Set by the block's own maker only where no `next` of the answer carries it. */
  then?: { tool: string; arguments: Next["arguments"] };
}

/** What the agent runs once the person says that their part is done: the line, and the same step as the MCP tool call. */
export interface AfterPress {
  command: string;
  tool?: string;
  arguments?: Next["arguments"];
}

/** A block's wait, as the line and as the tool call of the same step. */
export const waitFor = (step: Next): Pick<Human, "wait_command" | "then"> =>
  ({ wait_command: nextLine(step, true), ...(step.tool ? { then: { tool: step.tool, arguments: step.arguments } } : {}) });

/** A lock keeps the existing pay block shape but never asks for a payment. */
export const LOCK_SAY_HEAD = "This kit is locked.";
export const CHECK_KIT_HEAD = "Check kit access on the run page";
export const KIT_SAY_HEAD = "Pay for the kit on its run page";
/**
 * Check can estimate a run without confirming that the engine can run the model. This text is of a run on GPUs that RightNow
 * rents, and of one whose place nobody knows. `beforeStart` picks by the place, `beforeStartOf` tells which one a text opens with.
 */
export const BEFORE_START = "Our agent generates the kernels. If RightNow cannot run this model, the full hold goes back to your balance, not your card. A run that finds no gain has no kit, and it can still be charged.";
export const FUNDS_ELSEWHERE = "Adding funds elsewhere starts no run.";
export const PAID_START = "Once it is paid, the run starts by itself. If it cannot start, the money stays on your balance. Do not press Start again.";
export const DASHBOARD_FUNDS = `If Start asks for a card payment, check the amount there. ${PAID_START} ${FUNDS_ELSEWHERE}`;
/** From when a run on the person's own GPUs is charged. */
export const OWN_CHARGED = "On your own GPUs, once our first compiled version is made available to your machine, a run is charged for everything it used, unless the fault was ours.";
const BEFORE_START_THEIRS = `Our agent generates the kernels. Until our first compiled version is made available to your machine, the full hold goes back to your balance, not your card, if the run ends without a gain. ${OWN_CHARGED} A run that finds no gain has no kit, and it can still be charged.`;
export const beforeStart = (theirs: boolean): string => theirs ? BEFORE_START_THEIRS : BEFORE_START;
/** The one of the two that this text opens with, or null. No other text is ever passed on in its place. */
export const beforeStartOf = (text: unknown): string | null =>
  typeof text === "string" ? [BEFORE_START, BEFORE_START_THEIRS].find(own => text.startsWith(own)) ?? null : null;
export const startSayHead = (theirs: boolean): string => beforeStart(theirs) + " Press Start on the run's page";
export const fundsSayHead = (theirs: boolean): string => beforeStart(theirs) + " Only the workspace owner can add funds";
export const START_SAY_HEAD = startSayHead(false);
/** In either place. */
const opensWith = (say: string, head: (theirs: boolean) => string): boolean => say.startsWith(head(false)) || say.startsWith(head(true));

const HUMAN_WORDS: Record<HumanAction, string> = {
  approve_terminal: "Authorize this terminal",
  sign_in: "this terminal needs a sign-in the workspace owner authorizes.",
  pay: "pay on the run's page.",
  end_run: "end the run on its page, if you want it ended.",
  free_gpus: "stop what serves on the GPUs the kit needs.",
  start_run: "press Start on the Start page. Skip this step if you already pressed it.",
  answer: "answer the question on the run's page.",
  sign_model: "do the steps above at Hugging Face. Only you can.",
};

/** For a CLI-generated continuation. In an agent shell the next invocation defaults to JSON again. */
export function humanWaitLine(line: string, io?: Pick<Io, "entry" | "json">): string {
  return line.replace(/ --json$/, io?.entry === "shell" && !io.json && jsonByItself() ? " --human" : "");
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
  // Use only the local wording, with the same fixed part as the numbered Start invitation.
  const before = h.action === "start_run" ? [ownBill(true), ownBill(false)].find(bill => h.say.includes(bill)) ?? beforeStart(h.say.includes(OWN_CHARGED))
    : h.action === "pay" ? beforeStartOf(h.say) : null;
  if (before === null) return lines;
  const width = narrow?.width ?? terminalWidth(io?.tty?.out ? io.tty.outColumns : undefined);
  return [fitHint(before, width), ...(h.action === "start_run" ? [...lastStartWords(lastStartIn(h.say)).lines, fitHint(DASHBOARD_FUNDS, width)] : []), ...lines];
}

function actionLines(h: Human, person: boolean, next?: readonly Next[], narrow?: { width: number; page?: string; singleRun?: boolean }, io?: Io): string[] {
  // A terminal's sign-in: its own block (approveLines), then the command that waits for it.
  if (h.action === "approve_terminal") return [...approveLines(h.link ?? "", h.code), `Then run: ${humanWaitLine(h.wait_command, io)}`];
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
    : h.action === "pay" && opensWith(h.say, startSayHead) ? "press Start on the run page. Your balance covers this run."
    : h.action === "pay" && h.say.startsWith(KIT_SAY_HEAD) ? "buy the kit on the run's page."
    : h.action === "pay" && opensWith(h.say, fundsSayHead) ? "ask the workspace owner to add funds in the console."
    : HUMAN_WORDS[h.action];
  // Its steps and their addresses stand right above it.
  if (h.action === "sign_model") return [`${marks().wait} Your step: ${HUMAN_WORDS.sign_model}`, ...(run ? [`  Then run: ${run}`] : [])];
  const repeated = person && h.action === "pay" && h.link === narrow?.page && !/[?#]/.test(h.link ?? "");
  const label = `${marks().wait} Your step: `;
  let owner = label + step;
  if (repeated && narrow && owner.length > narrow.width) {
    if (opensWith(h.say, startSayHead)) owner = label + "press Start.\n  Your balance covers this run.";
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

/** The two presses of the page that takes a code: it checks the code first. The page of a browser sign-in has Authorize alone. */
export const CODE_PRESSES = "Continue, then Authorize";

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
    ? [`${m.wait} ${HUMAN_WORDS.approve_terminal}`, ...rows([["Open", link], ["Code", code], ["Press", CODE_PRESSES], ["Who", "the workspace owner, in any browser signed in to RightNow"], ...more])]
    : [`${m.wait} Press Authorize in your browser to sign in this terminal`, ...rows([["Link", link], ["Where", "this computer, in the browser where you use RightNow"], ["Who", "the workspace owner"], ...more])];
}

import { MCP_RUN_WAIT_MAX_S } from "./waits.ts";
export { MCP_CALL_WAIT_S } from "./waits.ts";

export interface Result {
  command: string;
  data: unknown;
  /** The human text. When absent, the data is printed as indented JSON. */
  text?: string;
  /** A note from the full text that the short terminal card keeps too. */
  cardNote?: string;
  /** A step only a person can take, printed beside data under --json (and over MCP), and after the text in a terminal. */
  human?: Human;
  /** The validated page already shown for a run payment or Start covered by the balance. Terminal layout only. */
  shownOrderPage?: string;
  /** Lines of the text that the command painted itself, by their plain words. For a terminal with colour only. */
  painted?: ReadonlyMap<string, string>;
  /** What to run next, printed beside data under --json (and over MCP). */
  next?: Next[];
  /** The step that is the person's yes to the question of this answer: printed as data.if_yes, never in next (consentApart).
   *  Null: the question that stands in this answer is not asked now, for an earlier yes covers what next runs. */
  ifYes?: Next | null;
  /** Lines a person reads after the human block, in a terminal only: never in --json or over MCP. */
  tail?: string[];
  /**
   * A successful read may still need the caller to stop. The CLI and MCP report
   * the same numeric exit (default 0) while ok stays true.
   */
  exit?: ExitName;
  /** What that exit says here, where exitMeans has no true sentence for it. */
  exitMeans?: string;
  /** The step that starts a kit which passed its own check here. For the person's own window that got it (kit-after.ts): never printed, and never in --json or over MCP. */
  starts?: Next;
}

/** A progress event: the CLI's own fixed words and numbers, never a program's output or a sentence a server wrote. */
export type AgentEvent = { event: string } & Record<string, unknown>;

/** The Start page for a GPU that is on no list of RightNow's, as rightnow prepare keeps it from the check. `card`: the GPU in words. `connect`: the line that lends this computer. */
export interface PlainPage { at_most_cents: number; count: number; kind?: string; link: string; card: string; connect: string; gpus?: string; revision?: string; kit?: KitPayment; fixed: boolean | null; until?: number; otherMemory?: true; trial?: true }

export interface Io {
  out: (s: string) => void;
  /** Only the final document can claim a pending update, never a progress event. */
  cliUpdate?: () => import("../renew.ts").UpdateNews | null;
  /** A redirected watch must deliver the previous lines before polling again. */
  watchDrain?: () => Promise<boolean>;
  /** Redirected human log follower only. A false result ends the reader before another fetch. */
  logPage?: (page: string) => Promise<boolean>;
  /** Confirm a log event on the terminal or JSON progress stream before saving its place. */
  logRecord?: (line: string) => Promise<boolean>;
  err: (s: string) => void;
  /** Writes a sign-in page or code to stderr, whatever stands behind it, and comes back once it is written: it has to be seen before the first wait. */
  approval?: (line: string) => Promise<void>;
  json: boolean;
  /** `--human` was typed. `rightnow version` shows its update steps for that word alone. */
  human?: true;
  /** Stops a long step from outside (an MCP cancel): it ends as if the person pressed Ctrl-C. */
  signal?: AbortSignal;
  /**
   * Set while programs of ours work on this very computer beside what the command shows: a piece of a run that it is lent to,
   * or a kit's own check. Nobody forces an exit then (main.ts ctrlC): what works here is ended in its own way first. The
   * words say what Ctrl-C does at this moment, and the line that moves shows them. A person's own terminal alone sets it.
   */
  holds?: string;
  /** While `holds` stands: whether this press of Ctrl-C counts. One press ends no run that is paid (core/press.ts). */
  counts?(): boolean;
  /** Local interruption state, never an argument. An ID is recorded only from an acknowledged submission. */
  order?: "preparing" | "submitting" | "rate_limited" | "registering" | "checking" | { id: string; state?: string; scope?: RunScope };
  /** The page behind the link was opened, and this command has said so: a lost answer that begins the wait again says it no second time. */
  pageOpened?: true;
  /** A person's own short command goes on from its check by itself, so the question of that check is shown to nobody. */
  noQuestion?: true;
  /** The person's public check, before GPU detection and defaults, as a line for their terminal alone. */
  publicOrder?: string;
  /** The command around this one asks its person about a converted copy, so this one hands that question back and asks nobody. */
  copyAsked?: true;
  /** Internal to prepare. No caller can supply these through arguments. */
  agentOrder?: { terms?: string; /** Where the kit starts for the last time: what the check said of this very GPU, and what the list said of its type then. */ last?: LastSaid; publicOnly?: true; machineCode?: string; pageUntil?: number; priceUntil?: number; attempt?: (hash: string) => string;
    /** The outer preparation is at a person's own terminal. Their connect will stay there. */
    foreground?: true;
    /** RightNow's list holds no such GPU as this computer's, and nothing was asked about it under its name. */
    onNoList?: "type" | "memory";
    /** Set for the check that describes that GPU itself: whether the person said yes to exactly these words. Without it nothing goes out. */
    described?: (sends: string) => boolean;
    /** A run starts on that GPU. Its Start page learns of it from this computer alone, and gives no press back. */
    plainPage?: PlainPage;
    /** A run on their own GPUs starts by the recording of one real call alone, and nothing else stops it: what the person hears of that. */
    recordFirst?: string };
  /** Takes the progress events instead of stderr (the MCP server turns them into progress notifications). */
  onEvent?: (e: AgentEvent) => void;
  /** The most seconds one call may wait for something to move. Set by the MCP server in code, never by an argument. */
  waitCapS?: number;
  /** One wait can have many rounds: for how long the ones before this round have waited, in milliseconds. Set by a command of ours in code. */
  waitedMs?: () => number;
  /** What is left of an agent's own limit while one command watches for the press of Start and then follows the run (watch-press.ts), in seconds. */
  watchS?: number;
  /** One outage can span the workspace check, the Start lookup and the first read of its run. */
  startConnection?: { read<T>(work: () => Promise<T>): Promise<T>; lost(error?: unknown): void; back(): void };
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

/** Why `Io.signal` ended where that is no word of the person: this program was asked to end from outside, or its computer shuts down. */
export const LEFT = "left";

/** A narrower terminal takes precedence over the usual 80-column layout. */
export function terminalWidth(columns?: number): number {
  return columns && Number.isInteger(columns) && columns > 2 ? Math.min(80, columns) : 80;
}

/** The last gate before the terminal (link.ts). Only a person's own screen is changed: every other reader gets the text as it is. */
export const shownOn = (s: string, terminal: boolean, env: Record<string, string | undefined> = process.env): string =>
  terminal && personsScreen() ? forTerminal(s, linksOn(true, env)) : s;

/** A command can report text directly or pass a structured event. Keep each write on one line. */
function jsonProgress(line: string): string {
  if (line.startsWith("{") && !/[\r\n]/.test(line)) {
    try { if (typeof JSON.parse(line).event === "string") return line; } catch { /* plain text */ }
  }
  return JSON.stringify({ event: "progress", say: line });
}

export function processIo(json: boolean): Io {
  // Help and completion need no device lookup. Check once if a run needs a kit destination.
  let canServe: boolean | undefined;
  return {
    out: (s) => process.stdout.write(shownOn(s.endsWith("\n") ? s : s + "\n", process.stdout.isTTY === true && !json)),
    // A line that moves stands on the bottom row at any time (slow.ts). What stays is printed above it, never into it.
    err: (s) => atOnce(() => writeProgress(json ? jsonProgress(s) + "\n" : shownOn(s.endsWith("\n") ? s : s + "\n", process.stderr.isTTY === true))),
    approval: async line => {
      await new Promise<void>(done => atOnce(() => writeProgress(json ? jsonProgress(line) + "\n" : shownOn(line + "\n", process.stderr.isTTY === true), () => done())));
    },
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

/** When a command last sent one, on the clock of performance.now (agent-wait.ts). */
const told = new WeakMap<Io, number>();
export const lastTold = (io: Io): number | undefined => told.get(io);
/** What a command says before its first event, whenever that comes (agent-wait.ts). It is said once. */
const opening = new WeakMap<Io, () => void>();
export const openWith = (io: Io, say: (() => void) | undefined): void => { if (say) opening.set(io, say); else opening.delete(io); };
/** A progress event: to io.onEvent when set, else one JSON line on stderr under --json, else nothing. */
export function event(io: Io, e: AgentEvent, write?: (line: string) => void): void {
  const open = opening.get(io);
  if (open) { opening.delete(io); open(); }
  told.set(io, performance.now());
  if (io.onEvent) io.onEvent(e);
  else if (io.json) (write ?? io.err)(JSON.stringify(e, forShell));
}

/** A word left for someone to fill in (<run id>, <model folder>, the <port> of a server that runs here): a step that holds one cannot run as it is. */
const PLACEHOLDER = /^(?:http:\/\/127\.0\.0\.1:)?<[a-z][a-z0-9 ]*>$/;

/** Whether a step runs as it is: no argv word and no string argument is a placeholder still to fill in. */
export function runnable(n: Next): boolean {
  return !n.argv.some((w) => PLACEHOLDER.test(w)) && !Object.values(n.arguments).some((v) => typeof v === "string" && PLACEHOLDER.test(v));
}

/**
 * The steps an agent may run as they are, for `next` under --json and over MCP. A step with a placeholder stays in the
 * person's text only, where the command built it. No step left: no `next` at all.
 */
function nextMember(steps: Next[] | undefined): { next?: Next[] } {
  const ready = steps?.filter(runnable).map(asTask) ?? [];
  return ready.length ? { next: ready } : {};
}

/**
 * The wait for a run's end, as an agent gets its line. A coding agent runs it as a background task and shows any exit but 0
 * as a failed one, so news of a run that goes on ends this line with 0, and data.outcome says what it is. A line without the
 * option keeps its 7 for scripts. The option is a shell's alone: a tool call has no exit, so `arguments` never carries it.
 */
export const NEWS_EXIT = "news-exit";
const taskWords = (argv: readonly string[]): string[] => argv.includes(`--${NEWS_EXIT}`) || !/^(?:run|optimize)$/.test(argv[1] ?? "") ||
  !argv.includes("--wait") || argv[argv.indexOf("--until") + 1] !== "done" || argv.at(-1) !== "--json" ? [...argv] : [...argv.slice(0, -1), `--${NEWS_EXIT}`, "0", "--json"];
export const asTask = (n: Next): Next => ({ ...n, argv: taskWords(n.argv) });
/** The same for a line that a human block keeps as text: the step that it was written from says it best, for a path in it can hold a space. */
const asTaskLine = (line: string, step?: Next): string => {
  if (step) return nextLine(asTask(step), true);
  const words = line.split(" "), task = taskWords(words);
  return task.length === words.length ? line : task.join(" ");
};

/** A hint's own line for a step that `next` names: that step as `next` gives it, with --json only where the hint had it. */
function inHint(line: string, next: readonly Next[] = []): string {
  for (const n of next) for (const json of [true, false]) if (nextLine(n, json) === line) return nextLine(asTask(n), json);
  return line;
}

const [SIGN_IN_FROM, SIGN_IN_TO] = SIGN_IN_HINT.split("rightnow login --json") as [string, string];

/** current() gives a missing sign-in a short title. An unreadable one keeps the reader's message and login action. */
export const unreadSignIn = (e: CliError): boolean => e.code === "signed_out" && e.title === undefined && "person" in e && e.human?.action === "sign_in";

/**
 * The hint of an answer whose one next step is the sign-in it names: short, for that sign-in's own answer says what follows it.
 * Without that step, or with another line in it, the hint keeps every word. So does the one of a sign-in that ran out: where a
 * page opens by itself and nobody is there, each answer names the next one, and only this hint says when to stop.
 */
function signInOnce(e: CliError, hint: string, next: readonly Next[] = []): string {
  const [step, more] = next;
  if (e.code === "code_expired" || e.human?.action !== "sign_in" || !step || more) return hint;
  const whole = SIGN_IN_FROM + nextLine({ ...step, argv: ["rightnow", ...step.argv.slice(1)] }, true) + SIGN_IN_TO;
  return hint.replace(whole, () => SIGN_IN_NEXT);
}

/** A step that holds the agent until something moves. */
const waits = (n: Next): boolean => n.argv.some((w) => /^--(?:wait|watch|follow)(?:=|$)/.test(w));

/**
 * The watch of a Start page: the one wait an answer with such a block still offers. A background task returns at once, so
 * the message with the page and the most it can cost stays the last one of the turn (SEEN_FIRST), and the person who
 * pressed and walked away needs no way back into the chat. Nothing else in `next` may hold the agent.
 */
const watchesStart = (n: Next): boolean => n.argv[1] === "optimize" && n.argv.includes("--start-attempt") && n.argv.includes("--until");
/**
 * The short read of the same page, where no background task can hold it: an agent that has the tools alone. It sees the press
 * as well, so it is called right behind the message, and the person never has to come back and say that they pressed.
 */
const readsStart = (n: Next | undefined): boolean => n?.argv[1] === "optimize" && n.argv.includes("--start-attempt") && n.argv.includes("--wait") && !n.argv.includes("--until");
const LOOKS_MIN = MCP_RUN_WAIT_MAX_S / 60;
/** What the agent promises its person beside the link, for each kind of host. Each is true only where it stands. */
const I_WATCH = "I watch for your press and follow the run while this session stays open, so you need not come back to tell me. I send stage updates at most once every 15 minutes. I tell you right away when the run ends or needs you.";
const I_LOOK = `I look for your press now, for up to ${LOOKS_MIN} minutes. After that, write to me and I look again.`;
const I_CANNOT_WATCH = "I cannot watch for your press from here. Tell me once you pressed Start, and I look the run up.";
/** How show_first ends: the turn ends with the message, and the next command waits for the person's word. */
const endTurn = (said: string, then: string): string => `Write this to your person and end your turn. When they say that ${said}, ${then}`;
const READ_FIRST = "Before you run anything else, your person has to read this:";

/**
 * What the agent reads before anything else: the message its person needs now, and what comes after their answer.
 * `byName`: the two lines of a Start page are not written out here, only where they stand in the same answer.
 */
function showFirst(h: Human, said: string, after: AfterPress | undefined, watch: Next | undefined, data: unknown, byName = false, looks = false): string {
  const most = (data as { at_most_cents?: unknown } | null | undefined)?.at_most_cents;
  const checked = checkedOf(data), signature = h.action === "sign_model" && hasNo(checked);
  const warning = h.action === "approve_terminal" && (data as { warning?: unknown } | null)?.warning;
  const message = [
    ...(typeof warning === "string" && !h.say.includes(warning) ? [warning] : []),
    ...checkedLines(checked, signature ? h.say : undefined, marks(), Infinity),
    // The price stands beside the link, never for a kit that is locked or bought on its own.
    ...((h.action === "start_run" || beforeStartOf(h.say) !== null) && typeof most === "number" ? [`At most ${usd(most)}.`] : []),
    ...(signature ? [] : [h.action === "start_run" ? typedInCode(h.say) : h.say]),
    ...(h.link && !h.say.includes(h.link) ? [`Link: ${h.link}`] : []),
    ...(h.code && !h.say.includes(h.code) ? [`Code: ${h.code}`] : []),
    ...(h.action === "start_run" && after ? [watch ? I_WATCH : looks ? I_LOOK : I_CANNOT_WATCH] : []),
  ].join("\n");
  if (looks) return [
    "Do these two, in this order.",
    `1. Write this to your person now:\n\n${message}`,
    `2. Then call next in the same turn. It only reads: it never presses Start and never orders. While data.start_state is pending call it again, for at most ${LOOKS_MIN} minutes in all. Then write them that you stopped looking, with the link once more, and end your turn. When they write, call it again.`,
  ].join("\n\n");
  if (watch && after) return [
    "Do these two, in this order.",
    `1. If you can run a command in the background, start ${byName ? "the one in next" : "this one"} there now. It waits for their press, then follows the run, and ends by itself. It only reads: it never presses Start and never orders.${byName ? "" : `\n${nextLine(asTask(watch), true)}`}`,
    `2. Write this to your person as the last message of your turn:\n\n${message}`,
    `Without background tasks write that message first, with this in place of its last line: ${I_LOOK}\nThen run ${byName ? "human.after_they_pressed.command" : "this"} in the same turn, with a tool limit above ${LOOKS_MIN} minutes. It only reads${byName ? "." : `:\n${after.command}`}`,
  ].join("\n\n");
  return `${READ_FIRST}\n\n${message}\n\n${endTurn(said, after ? `run:\n${after.command}` : "go on.")}`;
}

/** Which call sees the press of Start over MCP: a host without a watch looks for it once the person is back. */
const SEES_START = " That call sees the press and names the run. rightnow_run cannot: it needs the run's ID.";

/** show_first for a host that has the tools and no shell: the tool in place of the line. */
export function showFirstOverMcp(text: string, after: AfterPress, start = true): string {
  const line = `run:\n${after.command}`;
  return after.tool && text.endsWith(line) ? `${text.slice(0, -line.length)}call ${after.tool} with human.after_they_pressed.arguments.${start && after.tool === "rightnow_optimize" ? SEES_START : ""}` : text;
}

/** What only a person's yes puts into a line. */
const YES_FLAGS = ["agreed", "yes", "body-sha256", "post", "send"] as const;

/** Whether a step carries a yes. */
export const carriesYes = (n: Next): boolean => YES_FLAGS.some((f) =>
  (n.arguments[f] !== undefined && n.arguments[f] !== false) || n.argv.some((w) => w === `--${f}` || w.startsWith(`--${f}=`)));

/** Whether this answer puts a question to the person and has done nothing yet. */
const asks = (data: unknown): boolean => {
  const d = data as { state?: unknown; ask?: unknown } | null | undefined;
  return typeof d === "object" && d !== null && (d.state === "asks" || typeof d.ask === "string");
};

/**
 * `next` means: run it now, ask nobody. So the step of a yes never stands there: an agent that follows `next` would lend
 * a computer, end a paid run or send a file with nobody asked. The command names that step (ifYes) and an agent reads it
 * as data.if_yes, in the same shape. An answer that asks and names none gives its step with a yes there too, and while a
 * question waits for its yes there is nothing to run: "next" stays away whole.
 */
function consentApart(data: unknown, next: Next[] | undefined, ifYes: Next | null | undefined): { data: unknown; next: Next[] | undefined } {
  if (ifYes === null) return { data, next };
  const open = asks(data), yes = ifYes ?? (open ? next?.find(carriesYes) : undefined);
  const kept = yes ? undefined : next;
  const plain = typeof data === "object" && data !== null && !Array.isArray(data);
  return { data: yes && runnable(yes) && (plain || data === undefined) ? { ...(data as object | undefined), if_yes: asTask(yes) } : data, next: kept };
}

/** The call as it was typed, with other or more options: the step of a yes to that very call. */
export const typedAgain = (p: { words: readonly string[]; flags: ReadonlyMap<string, string | true> }, more: Record<string, string | true | undefined>): Next =>
  nextStep(p.words, null, { ...Object.fromEntries([...p.flags].filter(([name]) => name !== "json" && name !== "human")), ...more });

/**
 * The block and the next steps as an agent gets them (SEEN_FIRST). The command's own result keeps its steps as they are.
 * `once` is the Start page that optimize names in a shell: its message stands in show_first alone, and its two steps are
 * lines without the arguments of a tool call. A host cuts a long answer (ANSWER_MOST), and what it cuts is the next step.
 * `byName`: showFirst.
 */
function personFirst(human: Human | undefined, next: Next[] | undefined, data: unknown, once = false, byName = false): {
  first: { show_first?: string };
  steps: { human?: Human | (Omit<Human, "wait_command" | "then" | "say"> & { say?: string; after_they_pressed?: AfterPress }); next?: Next[] };
} {
  if (!human) return { first: {}, steps: nextMember(next) };
  const said = SEEN_FIRST[human.action];
  const { wait_command: command, then, ...block } = human;
  const own = (n: Next) => command !== "" && nextLine(n, true) === command;
  // A code, or a link that nothing opened: its line waits for the person's word, so it is no step in next.
  const resume = human.action === "approve_terminal" && !next?.length ? (data as { resume?: Next } | null)?.resume : undefined;
  const step = resume ?? next?.find(own);
  const state = (data as { state?: unknown } | null)?.state;
  // These two steps are continuations of the very same request. Keep the runnable step for both CLI and MCP.
  // They come before SEEN_FIRST is asked: a sign-in waits by itself there, and prepare still has to say that its page or code is shown.
  if (step?.argv[1] === "prepare" && ((state === "authorize" && human.action === "approve_terminal") || (state === "ready" && human.action === "start_run"))) {
    const first = resume ? String((data as { next_step?: unknown }).next_step)
      : state === "authorize" ? "Show data.say word for word now, with human.link and any human.code. Only the person presses Authorize. Run next to keep waiting. No reply is needed."
      : "Show data.say word for word once. Only the person presses Start and pays. Run next to watch now. No reply is needed.";
    // The sentence stands once, in data.say. A host cuts a long answer, and what it cuts is the next step.
    const { say, ...shown } = block;
    return { first: { show_first: first }, steps: { human: say === (data as { say?: unknown }).say ? shown : block, ...nextMember(next) } };
  }
  if (resume && command) {
    const after: AfterPress = { command: asTaskLine(command, resume), ...waitFor(resume).then };
    return { first: { show_first: showFirst(human, "they pressed Authorize", after, undefined, data) }, steps: { human: { ...block, after_they_pressed: after } } };
  }
  // The sign-in to start stands once: where it is the one step in next, the block does not repeat its line.
  if (human.action === "sign_in" && step && next?.length === 1) return { first: {}, steps: { human: block, ...nextMember(next) } };
  if (said === null) return { first: {}, steps: { human: command ? { ...human, wait_command: asTaskLine(command, step) } : human, ...nextMember(next) } };
  const after: AfterPress | undefined = command ? { command: asTaskLine(command, step), ...(step ? waitFor(step).then : then) } : undefined;
  const watch = human.action === "start_run" ? next?.find(watchesStart) : undefined;
  if (!watch && step && human.action === "start_run" && readsStart(step)) return {
    first: { show_first: showFirst(human, said, after, undefined, data, false, true) },
    steps: { human: block, ...nextMember([step, ...(next ?? []).filter(n => !own(n) && !waits(n))]) },
  };
  const { say: _say, ...unsaid } = block;
  const left = next?.filter((n) => n === watch || (!own(n) && !waits(n))).map((n) => once && n === watch && n.tool === null ? { ...n, arguments: {} } : n);
  return {
    first: { show_first: showFirst(human, said, after, watch, data, once && byName) },
    steps: { human: { ...(once ? unsaid : block), ...(after ? { after_they_pressed: once ? { command: after.command } : after } : {}) }, ...nextMember(left) },
  };
}

const resultExit = (r: Result) => EXIT[r.exit ?? "ok"];

/** A wait whose time is over while the run goes on: neither a failure nor an end. */
export const STILL_WAITING = "Still waiting. Nothing failed.";
/** A wait that ended to tell something once (run-news.ts). */
export const NEWS_TOLD = "The run goes on. data.say is news for the person. Nothing failed.";
/** Where a run's own outcome decides the exit, that is what it says (remote.ts OUTCOMES). */
const OUTCOME_MEANS: Readonly<Record<string, string>> = {
  no_gain: "The run ended without a confirmed gain. This command did not fail.",
  failed: "The run failed. This command did not.",
  payment: "The run waits for a payment. Nothing failed.",
  timeout: STILL_WAITING,
  ended: "The run has ended. This command did not fail.",
  still: "Nothing more is known of the run. This command did not fail.",
  stopped: "The wait was stopped, not the run. Nothing failed.",
  review: "The run waits for its owner. Nothing failed.",
  question: "The run waits for an answer to its question. Nothing failed.",
  gpu_started: NEWS_TOLD,
  first_faster: NEWS_TOLD,
  news: NEWS_TOLD,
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
  const d = r.data as { outcome?: unknown; start_state?: unknown; changed?: unknown; settled?: unknown; question?: unknown } | null;
  // A wait for one move that saw none ends as a wait for the end does: the same words, whatever its exit is.
  if ((r.exit ?? "ok") === "ok") return r.command === "run" && (d?.outcome === "gpu_started" || d?.outcome === "first_faster" || d?.outcome === "news") ? { exit_means: NEWS_TOLD } : r.command === "run" && d?.changed === false && d.settled === false && d.outcome === undefined && !d.question ? { exit_means: STILL_WAITING } : {};
  // prepare --watch returns the run's outcome under its own command name.
  const outcome = r.command === "run" ? d?.outcome ?? (r.exit === "stopped" ? "stopped" : null)
    : d?.start_state === "pending" ? "timeout" : r.command === "prepare" ? d?.outcome : null;
  return { exit_means: r.exitMeans ?? (typeof outcome === "string" && Object.hasOwn(OUTCOME_MEANS, outcome) ? OUTCOME_MEANS[outcome] : undefined)
    ?? EXIT_MEANS[r.exit!] ?? "One part of it did not work, and data says which. The rest did." };
}

/** A result as one JSON document: what --json prints, and with `tools` what an MCP tool call returns. */
export function resultBody(r: Result, tools = false): Record<string, unknown> {
  const untrusted = untrustedPaths({ data: r.data });
  const { data, next } = consentApart(r.data, r.next, r.ifYes);
  const once = !tools && r.command === "optimize" && r.human?.action === "start_run";
  const made = (byName: boolean): Record<string, unknown> => {
    const { first, steps } = personFirst(r.human, next, r.data, once, byName);
    return { ok: true, ...first, command: r.command, schema: RESULT_SCHEMA, exit: resultExit(r), ...exitMeans(r), data,
      ...(untrusted.length ? { untrusted } : {}), ...steps };
  };
  const whole = made(false);
  // A long name, a full commit and the file of a recorded call stand in each line. Both lines stay in the answer, each once.
  if (!once || bytesOf(whole) <= START_MOST) return whole;
  return guardLongStart(made(true));
}
const bytesOf = (body: Record<string, unknown>): number => Buffer.byteLength(JSON.stringify(body));

/** The most bytes of an answer that an agent's output holds whole. Its host cuts a longer one in the middle, and the agent runs another line. */
export const ANSWER_MOST = 8_192;
/** From here on the answer with a Start page names its two lines in show_first. The rest is room for a word that a newer RightNow adds. */
export const START_MOST = 7_900;

/** A joint Start can still exceed the host's display after shortening. Keep every pinned command and put the warning before the invitation. */
export function guardLongStart(body: Record<string, unknown>): Record<string, unknown> {
  if (body.command !== "optimize" || (body.human as { action?: string } | undefined)?.action !== "start_run") return body;
  const first = body.show_first, data = body.data as { runs?: unknown; record_sha256?: unknown } | undefined;
  if (!Array.isArray(data?.runs) || typeof data.record_sha256 !== "string" || typeof first !== "string" ||
      !first.startsWith(READ_FIRST) || bytesOf(body) <= ANSWER_MOST) return body;
  const lead = "Before you run anything else, read through the workspace step in next. If the reply is cut off, stop. Do not repeat the request. Read the full original reply before sharing the link. Your person has to read this:";
  return { ...body, show_first: lead + first.slice(READ_FIRST.length) };
}

/** Counted as it is printed, on one line, with the envelope and every step. */
export const answerBytes = (r: Result): number => bytesOf(resultBody(r));
/** `room` is for what the command around this one still puts into the answer. */
export const fitsAnswer = (r: Result, room = 0): boolean => answerBytes(r) <= ANSWER_MOST - room;

/** A copy that is too old gets its install line, which is the person's to run. A coding agent reads the refusal too. */
const carriesInstall = (e: CliError): e is CliError & { readonly data: { readonly install: string } } => e.code === "cli_outdated" && typeof e.data?.install === "string";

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
  // A line of the hint that `next` names too is the same command there and here.
  const words = e.hint?.split("\n").map(line => inHint(line, e.next)).join("\n") ?? null;
  // Wherever a refusal carries the install line, its hint says whose it is, on a line of its own.
  const hint = carriesInstall(e) ? [words, INSTALL_BY_PERSON].filter(Boolean).join("\n") : words;
  const { data, next } = consentApart(e.data, e.next, e.data?.if_yes as Next | undefined);
  const error = { code: e.code, message: e.message, hint: hint && signInOnce(e, hint, next), exit: EXIT[e.exit], retry_safe: safe, ...(data ? { data } : {}) };
  const untrusted = untrustedPaths({ error: { data: e.data } });
  const { first, steps } = personFirst(e.human, next, e.data);
  return { ok: false, ...first, command, schema: RESULT_SCHEMA, exit: error.exit, error,
    ...(typeof e.data?.for_owner === "string" && { data: { for_owner: e.data.for_owner } }),
    ...(untrusted.length ? { untrusted } : {}), ...steps };
}

function document(io: Io, body: Record<string, unknown>): void {
  const news = io.cliUpdate?.();
  io.out(JSON.stringify(news ? guardLongStart({ ...body, cli_update: news }) : body, forShell));
}

export function emit(io: Io, r: Result): number {
  if (io.json) document(io, resultBody(r));
  else {
    const tty = io.tty?.out === true;
    const singleRun = tty && r.command === "run";
    // A wait can outlast the visible page. Keep that link and separate the command from its label.
    const owner = singleRun && r.human?.action === "pay";
    const width = tty && (owner || r.shownOrderPage) ? terminalWidth(io.tty?.outColumns) : 80;
    const narrow = owner || ((width < 80 || singleRun) && r.shownOrderPage) ? { width, page: r.shownOrderPage, singleRun } : undefined;
    // The prepared review already contains the whole Start message and its link.
    const action = r.command === "prepare" && r.human?.action === "start_run" && r.next?.[0]?.tool === "rightnow_prepare"
      ? ["Then follow this run:", humanWaitLine(r.human.wait_command, io)]
      : r.human ? humanLines(r.human, tty, r.next, narrow, io) : [];
    const text = [r.text ?? JSON.stringify(r.data, null, 2), ...action, ...(r.tail ?? [])].join("\n");
    const help = r.command === "help" || (r.command === "mcp" && text.startsWith("Usage:"));
    io.out(help ? paintHelp(text, colourOn(tty)) : paintLines(personsScreen() && tty ? r.command === "connect" ? folded(text, io.tty?.outColumns) : narrowed(text, io.tty?.outColumns) : text, colourOn(tty), marks(), r.painted));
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

/** Keep the refusal with its row, leaving the order of all other checks alone. */
export function checkedLines(checked?: readonly CheckedRow[], reason?: string, m = marks(), width = 80): string[] {
  if (!checked?.length) return [];
  const lines = [CHECKED_TITLE];
  const add = (mark: string, text: string) => {
    const indent = " ".repeat(mark.length);
    lines.push(mark + fitHint(text, width - mark.length).replaceAll("\n", "\n" + indent));
  };
  const no = checked.find(row => row.said === "no");
  if (no) {
    add(`  ${m.failed} `, no.says);
    if (reason) add("    ", reason);
  }
  for (const row of checked) {
    if (row !== no) add(`  ${row.said === "yes" ? m.done : m.going} `, row.says);
  }
  return lines;
}

/** A refusal that already has its own lines. Move them under the no only when there is one. */
export function checkedRefusal(checked: CheckedRow[] | undefined, lines: string[], width = 80): string[] {
  return hasNo(checked) ? checkedLines(checked, lines.map(line => line.trimStart()).join("\n"), marks(), width)
    : [...checkedLines(checked, undefined, marks(), width), ...lines];
}

/** The widest line of a hint: emitError prints each line two spaces in, so a hint stays within 80 columns. */
const HINT_WIDTH = 78;

/** Words that follow a command in a sentence and are never one of its words or a flag's value ("--new to sign in"). */
const PLAIN_WORDS = new Set(
  "a again an and anyway as at be before but can cannot does first for from has if in instead into is it its may meanwhile must not now on once or so than that the then this to until was when will with".split(" "),
);

/** The lines of other programs a hint may hold, each copied whole from one line. */
const OTHER_LINES = new Set(["docker pull", "pip install", "hf download"]);
/** The same two programs started as a module of a Python: `PYTHON -I -m huggingface_hub.cli.hf download`. */
const MODULES = new Set(["pip install", "huggingface_hub.cli.hf download"]);
/** Where the argument of such a line stands in the words, from its first word on. Null: no such line begins here. */
function otherLine(words: readonly string[], at: number): number | null {
  if (OTHER_LINES.has(`${words[at]!.replace(/^[("'`]+/, "")} ${words[at + 1]}`)) return at + 2;
  const m = words[at + 1] === "-I" ? at + 2 : at + 1;
  return words[m] === "-m" && MODULES.has(`${words[m + 1]} ${words[m + 2]}`) ? m + 3 : null;
}

// Keep the quoted arguments written by commandLine intact, including doubled PowerShell
// quotes and POSIX apostrophes. Only the even parts contain prose or unquoted flags.
function hintParts(line: string): string[] {
  return line.includes("rightnow") || line.includes(" -m huggingface_hub.cli.hf ")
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
  const words = hintParts(text).flatMap((part, i) => i % 2 ? [part] : part.split(BREAKS).filter(Boolean));
  const bare = (w: string) => w.replace(/^[("'`]+/, "").replace(/[.,;:!?)"'`]+$/, "");
  const endsClause = (w: string) => /[.,;:!?)]$/.test(w);
  const isCli = (w: string | undefined) => w !== undefined && /(?:^rightnow(?:\.exe)?|[\\/]rightnow[^\\/]*)$/.test(bare(w));
  const pieces: string[] = [];
  for (let i = 0; i < words.length; i++) {
    // A line of another program a hint gives (kit/engine.ts, kit/weights.ts): its argument, then each flag with its value.
    const argument = otherLine(words, i);
    if (argument !== null) {
      let end = argument;
      if (pieces.at(-1) === "&") words[i] = `${pieces.pop()} ${words[i]}`;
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
  if (e.code === "usage" && e.message === "RIGHTNOW_TOKEN is not a token.") return "Unset RIGHTNOW_TOKEN, or set a current one. A key for a server is made on the run's Kit page: Key for a server.";
  if (!e.hint) return e.code === "usage" && help ? help : ERRORS[e.code].say;
  if (e.hint === "This command takes no flags but --json.") return withHelp(["This command takes no flags."]);
  const flags = /^Flags of this command: (.+)\.$/.exec(e.hint);
  if (flags) {
    // A long list wraps with its names under the first one. A person's own terminal has the likely ones alone (core/args.ts).
    const { likely } = e as CliError & { likely?: string[] };
    const names = likely ?? flags[1]!.split(", ").filter((x) => x !== "--json"), head = likely ? "Some of its flags:" : "Flags:";
    const lines: string[] = [];
    let line = head;
    names.forEach((f, i) => {
      const piece = ` ${f}${i < names.length - 1 ? "," : ""}`;
      if (line !== head && line.length + piece.length > limit - 2) {
        lines.push(line);
        line = " ".repeat(head.length) + piece;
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

/** A paid run that waits for its GPUs, in its page's own words for the money. */
const CANCEL_ORDER = "While its page shows Cancel order, press it there and the run never starts. What you paid for it then goes back to your balance in full.";
/** The button of the run's page that the refusal names. It follows the run, not the command that asked. */
const pressed = (e: CliError, command: string): string => "press" in e && typeof e.press === "string" ? e.press : command;

/** Beside Stop run: about what it would charge now, where the run's page says so, else the word to look there first. */
const stopCharge = (e: CliError, command: string): string => pressed(e, command) !== "stop" ? "" :
  ` ${"charge" in e && typeof e.charge === "string" ? e.charge : "Review any charge before deciding."}`;

export function emitError(io: Io, command: string, e: CliError): number {
  if (io.json) {
    document(io, errorBody(command, e));
  } else {
    const width = terminalWidth(io.tty?.err ? io.tty.errColumns : undefined) - 2;
    // Stop and Withdraw hand over the page. On a terminal, give one reason and one
    // action. Keep the editor-specific explanation when it prevented a withdrawal.
    const end = io.tty?.out && io.tty.err && e.code === "end_needs_person" && e.human?.action === "end_run" &&
      (command === "stop" || command === "withdraw") ? e.human : undefined;
    const message = (end && "person" in e && typeof e.person === "string" ? e.person : e.title ?? e.message).replace(/`/g, "");
    // What stands in the way of a stop or a withdrawal takes more than one line on most screens.
    const ends = io.tty?.err === true && (command === "stop" || command === "withdraw");
    const wrap = command === "models" || command === "kit pull" || command === "logs";
    const title = end || ends || wrap || width < HINT_WIDTH ? fitHint(message, wrap ? Math.min(width, HINT_WIDTH) : width).replaceAll("\n", "\n  ") : message;
    const checked = command === "check" || command === "optimize" ? checkedOf(e.data) : undefined, no = hasNo(checked);
    if (no) {
      const reason = `${message}\n${personWords(e, command, width - 2)}`;
      io.err(paintLines(checkedLines(checked, reason, marks(), width + 2).join("\n"), colourOn(io.tty?.err === true)));
    } else {
      io.err(paintLines([`${e.calm ? marks().wait : marks().failed} ${title}`, ...checkedLines(checked, undefined, marks(), width + 2)].join("\n"), colourOn(io.tty?.err === true)));
    }
    if (e.code === "kit_busy" && e.data?.reason === "taken_over") return EXIT[e.exit];
    if (end) {
      const press = pressed(e, command);
      const action = press === "stop" ? "To end it now, press Stop run." : press === "withdraw" ? "To prevent it from starting, press Withdraw." : CANCEL_ORDER;
      const instruction = action.length > width ? action.replace(", ", ",\n") : action;
      const notice = fitHint(`Confirm workspace and run ID.${stopCharge(e, command)}\n${instruction} This cannot be undone.`, width);
      // Keep each copyable value intact, on its own line when the label would crowd it.
      const row = (label: string, value: string) => `  ${label}${label.length + 1 + value.length <= width ? " " : "\n"}${value}`;
      const lines = [`${marks().wait} ${notice.replaceAll("\n", "\n  ")}`, row("Open:", end.link ?? ""), row("Then run:", humanWaitLine(end.wait_command, io))];
      io.err(paintLines(lines.join("\n"), colourOn(true)));
      return EXIT[e.exit];
    }
    const workspace = e.data?.workspace as { name?: unknown } | undefined;
    if (e.code === "not_found" && typeof workspace?.name === "string" && workspace.name !== "") {
      io.err(`  Workspace   ${JSON.stringify(workspace.name)}`);
    }
    if (!no && !(e.title !== undefined && (e as { person?: unknown }).person === "")) io.err((pressed(e, command) === "cancel" ? fitHint(CANCEL_ORDER, width) : personHint(e, command, width)).split("\n").map((l) => width < HINT_WIDTH && l.length > width ? l : `  ${l}`).join("\n"));
    const person = e.human ? humanLines(e.human, io.tty?.out === true, e.next, undefined, io) : [];
    if (command === "stop" && e.human?.action === "end_run") person.unshift(`  Confirm workspace and run ID.${stopCharge(e, command)}`);
    if (person.length) io.err(paintLines(person.join("\n"), colourOn(io.tty?.err === true)));
    if (carriesInstall(e)) {
      // Without a person's terminal a coding agent may read this.
      if (io.tty?.err !== true) io.err(`  ${INSTALL_BY_PERSON}`);
      io.err(e.data.install);
    }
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
export const psQuote = (w: string): string => `'${w.replace(/['\u2018\u2019\u201A\u201B]/g, "$&$&")}'`;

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
        if (command === "kit" && flag === "--second" && w === "<second model folder>") return "SECOND_DIR";
        if (command === "kit" && flag === "--sounds" && w === "<folder of recordings>") return "SOUNDS_DIR";
        if (command === "kit" && flag === "--requests" && w === "<folder of examples>") return "EXAMPLES_DIR";
        if (command === "kit" && flag === "--requests" && w === "<file of requests>") return "REQUESTS_FILE";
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

/** Whether this names npm's starter, and no program by its path. */
export const isStarter = (bin: string): boolean => bin === "rightnow" || bin === "rightnow.cmd";
/** Keep npm's launcher for package binaries, including aliases and temporary npx copies.
 * A separate installation can live deeper inside a dependency's project.
 * On Windows npm lays three starters. PowerShell takes the one that its own rule refuses, so a line names the one that starts in every shell. */
export function selfBin(execPath: string = process.execPath): string {
  const parts = execPath.split(/[\\/]/);
  const name = parts.at(-1) ?? "";
  if (!name.startsWith("rightnow")) return "rightnow";
  const starter = /\.exe$/i.test(name) ? "rightnow.cmd" : "rightnow";
  const root = parts.lastIndexOf("node_modules");
  if (root < 0) return execPath;

  // Keep direct package paths and shims on the launcher. It resolves bin/rightnow
  // even when the package has an alias or is linked into a different store.
  const packageEnd = root + (parts[root + 1]?.startsWith("@") ? 2 : 1);
  if (parts.length - 2 <= packageEnd || /^\.?bin$/i.test(parts.at(-2) ?? "")) return starter;
  return /^(?:\/|[A-Za-z]:[\\/])/.test(execPath) && /^rightnow(?:\.exe)?$/.test(name) ? execPath : starter;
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

/** Our own program inside npm's package, where npm keeps it from one version to the next. Whoever gives an entry with it has it checked first (npm-program.ts). */
export const isNpmProgram = (path: string): boolean => NPM_PROGRAM.test(path);
const NPM_PROGRAM = /^[A-Za-z]:\\(?!.*\\_npx\\).*\\node_modules\\@rightnowai\\cli-windows-[a-z0-9]+\\bin\\rightnow\.exe$/i;
/**
 * The MCP entry for an agent's host, its members in the installers' fixed order: this binary's absolute path when this
 * process is the installed binary, else `rightnow` (npm's command, whose launcher checks the binary's signature at every
 * start, and which outlives npx's cache). A host starts the entry with no shell. On Windows npm's `rightnow` is a .cmd
 * file, which such a start never finds, so cmd starts it there (/d: no AutoRun line of cmd's own reaches the server's
 * stdout). cmd looks in the folder it starts in before PATH, so a rightnow.cmd planted in a project the agent opens would
 * run in place of ours (and npm's shim then finds node the same way): NoDefaultCurrentDirectoryInExePath turns that off.
 * But cmd and node are programs with a console: a host without one gets a black window for as long as the server runs, and only
 * our own program asks Windows for none (scripts/no-window.ts). So there the entry names the program of npm's own package by its
 * path, as after our installer. An update by npm lays the new one at the same path. A copy that npx fetched for one call has no
 * path that stays, so that one keeps cmd.
 */
export type McpEntry = { mcpServers: { rightnow: { command: string; args: string[]; env?: Record<string, string> } } };
/** "full" is `rightnow mcp` as it is: it lists the tools of the way, and another that only reads answers too. "all" lists every one. */
export type McpMode = "full" | "all" | "version-only" | "plan-only" | "read-only" | "run-only";
export function mcpEntry(execPath: string = process.execPath, platform: string = process.platform, mode: McpMode = "full"): McpEntry {
  const bin = selfBin(execPath);
  const args = mode === "full" ? ["mcp"] : ["mcp", "--" + mode];
  if (platform === "win32" && NPM_PROGRAM.test(execPath)) return { mcpServers: { rightnow: { command: execPath, args } } };
  if (platform === "win32" && isStarter(bin)) {
    return { mcpServers: { rightnow: { command: "cmd", args: ["/d", "/c", "rightnow", ...args], env: { NoDefaultCurrentDirectoryInExePath: "1" } } } };
  }
  return { mcpServers: { rightnow: { command: bin, args } } };
}

/**
 * What still takes the short address beside the ID: a saved report is held to both, and its receipts keep both. A sign-in
 * takes the short address alone (login has no ID to compare), so it never comes here with one.
 */
const TAKES_BOTH = ["kit verify", "prepare"];

/** A next step for the command `words`: its argv (ending in --json) and the same MCP tool call. */
export function nextStep(words: readonly string[], pos: { name: string; value: string } | null, flags: Record<string, string | number | true | undefined> = {}): Next {
  // Behind npm this is `rightnow`, never the program inside node_modules: npm's starter holds its signature at every start.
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
    // A download keeps only the workspace and any check of the private file list.
    if (read || download) flags = { ...flags, ...readFlags(pos.value, words[0] === "run", download) };
  }
  const profile = activeProfile();
  if (profile && !flags.workspace && !flags["workspace-id"]) {
    if (words[0] === "login") flags = { ...flags, workspace: profile.workspace };
    else if (["run", "runs", "logs", "stop", "check", "prepare"].includes(words[0]!) ||
      (flags["no-send"] && (words.join(" ") === "kit pull" || (words[0] === "deploy" && !flags["resume-kit"] && !flags.stop)))) {
      flags = { ...flags, "workspace-id": profile.workspaceId };
    }
  }
  const stays = profile && (flags["workspace-id"] === undefined || flags["workspace-id"] === profile.workspaceId) &&
    (flags.workspace === undefined || flags.workspace === profile.workspace) && !(words[0] === "deploy" && (flags["resume-kit"] || flags.stop)) && !localPreview(words[0]!, key => flags[key] !== undefined);
  // One company has one ID. It never changes, and every command compares it with the sign-in's own before it reads or sends.
  // Keep the short address too when it binds a preparation, a saved run or a report.
  // A preview has not compared an explicit slug yet. Keep it alongside the saved ID until the check does.
  const preview = words[0] === "check" && (flags["dry-run"] === true || flags["body-sha256"] !== undefined);
  if (flags["workspace-id"] !== undefined && !preview && !flags["save-resume"] && !TAKES_BOTH.includes(words.join(" "))) flags = { ...flags, workspace: undefined };
  for (const [name, v] of Object.entries(flags)) {
    if (v === undefined) continue;
    if (v === true) argv.push(`--${name}`);
    else {
      // Only argv needs text. Keep opaque values such as -h, --help or -- attached to their option.
      const text = String(v);
      if (text.startsWith("-") || (name === "after" && text === "@last")) argv.push(`--${name}=${text}`);
      else argv.push(`--${name}`, text);
    }
    args[name] = v;
  }
  argv.push("--json");
  const step = { argv, tool: `rightnow_${words.join("_").replaceAll("-", "_")}`, arguments: args };
  // Whoever typed --profile gets it back in each line that stays with that sign-in: another one of this computer can be in the same
  // workspace. What prepare keeps for later calls, tools among them, stays without it, and gets it at the very end (invoke.ts).
  const name = stays && TAKES_PROFILE.has(words.join(" ")) && !typedProfile("prepare") ? typedProfile() : undefined;
  return name ? { ...shellProfileStep(step, name), tool: step.tool } : step;
}

/** A tool cannot choose a sign-in, so a line that names a profile is written without one. Inside, its step is still known by its tool. */
const forShell = (_key: string, v: unknown): unknown => {
  const step = v as (Partial<Next> & Partial<AfterPress>) | null;
  if (typeof step !== "object" || step === null || typeof step.tool !== "string") return v;
  if (Array.isArray(step.argv)) return step.argv.includes("--profile") ? { ...step, tool: null } : v;
  if (typeof step.command !== "string" || !step.command.includes(" --profile ")) return v;
  const { tool: _tool, arguments: _args, ...line } = step;
  return line;
};

// A tool cannot select this folder. Leave the name out of its arguments.
export function shellProfileStep(step: Next, name: string): Next {
  if (step.run_on || step.argv.at(-1) !== "--json") return step;
  return { ...step, argv: [...step.argv.slice(0, -1), "--profile", name, "--json"], tool: null };
}

/** The machine that every form of deploy asks for. */
export const GPU_MACHINE = "the Linux machine with the GPUs";
/** A step for another machine than this one. An agent reads that in the step itself, as a person reads it beside the line. */
export function awayStep(n: Next, machine = GPU_MACHINE): Next {
  const argv = ["rightnow", ...n.argv.slice(1)];
  const profile = argv.indexOf("--profile");
  if (profile !== -1) argv.splice(profile, 2);
  return { ...n, argv, run_on: machine };
}
export { onPersonsScreen, personsScreen } from "./screen.ts";

/**
 * What a read carries from one step to the next so that an agent never follows another run or another company. A person's
 * own sign-in and the run's ID say both already, so their line goes without. Only reads: a line that orders, stops or
 * withdraws keeps every word it has, since those words are what keeps it from happening twice.
 */
const CARRIED = ["--workspace-id", "--run-page-sha256", "--run-settings", "--run-model-sha256"];
const READS = ["run", "runs", "logs", "check"];
function personArgv(argv: readonly string[]): readonly string[] {
  const typed = typedHere();
  if (!typed || typed.has("resume") || argv.includes("--save-resume") || !(READS.includes(argv[1] ?? "") || (argv[1] === "kit" && argv[2] === "pull"))) return argv;
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i]!.split("=")[0]!;
    if (name === "--wait" && argv[1] === "run" && argv.includes("--until") && !typed.has("wait")) continue;
    // Whoever named a company keeps it in the line, by the name that they gave or by its ID.
    const files = name === "--run-settings" && selectedFiles(argv[i]!.split("=")[1] ?? argv[i + 1]);
    if (files || !CARRIED.includes(name) || typed.has(name.slice(2)) || (name === "--workspace-id" && (typed.has("workspace") || activeProfile()))) out.push(argv[i]!);
    else if (!argv[i]!.includes("=")) i++;
  }
  return out;
}

/** A next step as a person types it: its argv (without --json unless kept), written for this machine's shell (commandLine). */
export const nextLine = (n: Next, keepJson = false, shell: LineShell = lineShell()): string => lineOf({ ...n, argv: [...personArgv(n.argv)] }, keepJson, shell);
/** Preserve every selector for a command that may be copied into another workspace. */
export const scopedLine = (n: Next): string => lineOf(n, false, lineShell());
function lineOf(n: Next, keepJson: boolean, shell: LineShell): string {
  // A step for another machine, and a program that is not this one, keep the name that they have.
  const all = !n.run_on && n.argv[0] === selfBin() ? [shownBin(), ...n.argv.slice(1)] : n.argv;
  if (keepJson || all.at(-1) !== "--json") return commandLine(all, shell);
  const argv = all.slice(0, -1);
  if (humanReadLine(n)) argv.push("--human");
  return commandLine(argv, shell);
}
/** A line of this CLI that a person can copy, by the name that this program has here. */
export const ownLine = (...words: string[]): string => commandLine([shownBin(), ...words]);

/** Whether a shell finds this very program under its plain name. Another copy of it, an older one too, is another program. */
export function named(execPath: string = process.execPath, at: string | null = Bun.which("rightnow", { PATH: process.env.PATH ?? "" })): boolean {
  try {
    if (at === null) return false;
    const path = realpathSync(at), running = realpathSync(execPath);
    return process.platform === "win32" ? path.toLowerCase() === running.toLowerCase() : path === running;
  } catch { return false; }
}
/** Asked once for a program and its PATH, so a long page looks at the disk once. */
let byName: { of: string; is: boolean } | undefined;
/** The name to type for this program: the plain one where that starts this very program, else its whole path. */
export function typedBin(): string {
  const own = selfBin(), of = `${process.execPath}\0${process.env.PATH ?? ""}`;
  if (isStarter(own)) return own;
  if (byName?.of !== of) byName = { of, is: named() };
  return byName.is ? "rightnow" : own;
}
/** The same where a line is printed: an agent, a pipe and --json have no screen of a person's, and keep the whole path. */
const shownBin = (): string => (personsScreen() ? typedBin() : selfBin());

/**
 * Text for the terminal's own width, whatever it was written for: a line that is longer breaks between words. What stands beside
 * a name goes on under itself. A link and a line to copy stay in one piece, so the terminal alone wraps them.
 */
export function narrowed(text: string, columns: number | undefined): string {
  if (!columns || columns < 24) return text;
  const own = selfBin();
  // The names of the start screen have a column of one letter more than those of rightnow doctor, and a card's rows of a run
  // that our agent made have a wider one (person-order.ts wideRow).
  const beside = (line: string): number | undefined => [13, ...(/^ {2}\S/.test(line) ? [14, ...(line[15] === " " ? [17] : [])] : [])].find(at => line[at - 1] === " " && line[at] !== " " && line.slice(0, at - 1).trim());
  // What is there to copy begins with the name or stands behind a colon. A sentence that names the command breaks like any other.
  const copied = (line: string): boolean => line.includes(`${own} `) || /(?:^|: +)rightnow \S/.test(line.trim());
  return text.split("\n").flatMap(line => {
    if (line.length < columns || /https?:\/\//.test(line) || copied(line) || HF_LINE.test(line)) return [line];
    const lead = /^ */.exec(line)![0].length, under = " ".repeat(beside(line) ?? lead);
    const out = [" ".repeat(lead)];
    for (const [i, word] of line.slice(lead).split(/(?<=\S)(?<!\bUSD(?= \d)) (?=\S)/).entries()) {
      const last = out.at(-1)!;
      if (i > 0 && last.trim() && last.length + 1 + word.length >= columns) out.push(under + word.trimStart());
      else out[out.length - 1] = last + (i > 0 && last.trim() ? " " : "") + word;
    }
    return out;
  }).join("\n");
}

/** What Hugging Face's own command does is a line to copy too, and it has no form that hintPieces knows. */
const HF_LINE = /(?:^|[\s\\/"'])hf(?:\.exe)?["']? (?:auth|download) |huggingface_hub\.cli\.hf /;
/**
 * A long text of rightnow connect on a person's own screen, at any width: a line ends between two words and never in one, and
 * what stands behind a mark or a dash goes on under itself. No word changes. A link and a line to copy stay in one piece.
 */
export function folded(text: string, columns: number | undefined): string {
  if (!columns || columns < 24) return text;
  const width = terminalWidth(columns) - 2;
  return text.split("\n").map(line => {
    if (line.length <= width || HF_LINE.test(line)) return line;
    const lead = /^ *(?:[^\w\s"'([/\\] |\d\. )?/.exec(line)![0].length;
    return fitHint(line.slice(lead), width - lead).split("\n").map((l, i) => (i === 0 ? line.slice(0, lead) : " ".repeat(lead)) + l).join("\n");
  }).join("\n");
}

/** A step for another machine than this one, as a person types it there: never by the path of the program here, and always as a POSIX shell reads it. */
export const awayLine = (n: Next, keepJson = false): string => lineOf(awayStep(n), keepJson, "posix");

/** The same restricted command appears in setup help and the correction for a misplaced flag. */
export const CLAUDE_PLAN_PREVIEW = "rightnow mcp --config --plan-only --human";

/** Only static help examples with plain, unquoted words. Keep local paths out of redirected help.
 * Preserve explicit JSON lookups. Never change the output mode of a suggested service or account action. */
export function helpExample(example: string, terminal: boolean): string {
  const argv = example.split(" ");
  if (argv[0] !== "rightnow" || !argv.every(word => PLAIN_WORD.test(word))) return example;
  if (terminal) argv[0] = jsonByItself() ? selfBin() : typedBin();
  const humanRead = argv.includes("--help") || /^(?:help|guide|whoami|doctor|check|runs?|logs|stop)$/.test(argv[1] ?? "") ||
    (argv[1] === "mcp" && argv.includes("--config")) ||
    example === "rightnow kit check KIT_DIR" ||
    example === "rightnow kit verify --last --model MODEL_DIR KIT_DIR" ||
    example === "rightnow setup --target claude --dry-run" ||
    /^rightnow setup(?: agent)? --target codex(?: --(?:dry-run|plan-only))?$/.test(example) ||
    example === "rightnow update --check --no-send --model MODEL_DIR KIT_DIR";
  if (humanRead && jsonByItself() && !argv.includes("--human") && !argv.includes("--json")) argv.push("--human");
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
