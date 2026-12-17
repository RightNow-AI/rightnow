import { servesKits } from "./agent.ts";
import { ERRORS, retrySafe } from "./codes.ts";
import { CliError, EXIT, type ExitName } from "./errors.ts";
import { colourOn, marks, paintLines, rows } from "./style.ts";
import { untrustedPaths } from "./untrusted.ts";

/**
 * One result per command. With --json the CLI prints exactly one JSON document on stdout and nothing else, so a coding
 * agent can parse it; without it, a short human text. Progress goes to stderr only: a person's lines in a terminal,
 * and under --json zero or more JSON lines {event, ...} (event() below).
 */

/** One step an agent can take next: the exact command line, and the same step as the MCP tool call (null when the step has no tool form, as a --watch does not: watch is not an MCP flag). */
export interface Next {
  argv: string[];
  tool: string | null;
  arguments: Record<string, unknown>;
}

/** The steps only a person takes, as closed words. */
export const HUMAN_ACTIONS = ["approve_terminal", "sign_in", "pay", "end_run", "free_gpus", "start_run"] as const;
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

/**
 * How the sentence of a pay block for a paid kit that is shut opens (core/human.ts lockSay). A person reads such a block
 * as the payment to sort out, never as a payment to make.
 */
export const LOCK_SAY_HEAD = "The kit is paid and shut";

const HUMAN_WORDS: Record<HumanAction, string> = {
  approve_terminal: "Authorize this terminal",
  sign_in: "this terminal needs a sign-in the workspace owner authorizes.",
  pay: "pay on the run's page.",
  end_run: "end the run on its page, if you want it ended.",
  free_gpus: "stop what serves on the GPUs the kit needs.",
  start_run: "press Start on the Start page.",
};

/**
 * A human block as a person reads it in a terminal. With `person` (a person's own terminal: stdout a terminal, --json
 * off), a pay block's line to run is the person's own command, `rightnow run <id> --watch`, which follows the run on
 * their screen. In a pipe, under --json and over MCP the block keeps the agent's wait_command.
 */
export function humanLines(h: Human, person = false): string[] {
  // A terminal's sign-in: its own block (approveLines), then the command that waits for it.
  if (h.action === "approve_terminal") return [...approveLines(h.link, h.code), `Then run: ${h.wait_command.replace(/ --json$/, "")}`];
  // The person's own line follows the run on their screen (--watch, not an MCP flag, so the step has no tool form).
  const run = person && h.action === "pay" && h.run !== undefined ? nextLine({ ...nextStep(["run"], { name: "id", value: h.run }, { watch: true }), tool: null }) : h.wait_command.replace(/ --json$/, "");
  // No code yet: the error's own hint already says to run the sign-in, which prints the code and the page to approve
  // it on. Under --json the block stays, for the agent to show the person.
  if (h.action === "sign_in" && !h.code) return [];
  const step = h.action === "pay" && h.say.startsWith(LOCK_SAY_HEAD) ? "sort out the kit's payment on the run's page." : HUMAN_WORDS[h.action];
  return [`${marks().wait} Your step: ${step}`, `  Open: ${h.link}`, ...(h.code ? [`  Code: ${h.code}`] : []), `  Then run: ${run}`];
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
  /** What to run next, printed beside data under --json (and over MCP). */
  next?: Next[];
  /** Lines a person reads after the human block, in a terminal only: never in --json or over MCP. */
  tail?: string[];
  /**
   * The exit code of a result that is no failure and not done either (`run --wait --until done`, whose data.outcome
   * names why). Absent: 0. The JSON document is the same, and ok stays true.
   */
  exit?: ExitName;
}

/** A progress event: the CLI's own fixed words and numbers, never a program's output or a sentence a server wrote. */
export type AgentEvent = { event: string } & Record<string, unknown>;

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  json: boolean;
  /** Stops a long step from outside (an MCP cancel): it ends as if the person pressed Ctrl-C. */
  signal?: AbortSignal;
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
  /** Whether stdout and stderr are terminals (set by src/main.ts): colour is drawn only on one (core/style.ts). */
  tty?: { out: boolean; err: boolean };
  /**
   * Whether this machine can serve a kit (core/agent.ts servesKits), set by the entry point from the machine itself. A
   * run whose kit is ready names its pull here, else the deploy for the Linux machine with the GPUs. Unset reads as yes.
   */
  servesKits?: boolean;
}

export function processIo(json: boolean): Io {
  return {
    out: (s) => process.stdout.write(s.endsWith("\n") ? s : s + "\n"),
    err: (s) => process.stderr.write(s.endsWith("\n") ? s : s + "\n"),
    json,
    entry: "shell",
    tty: { out: process.stdout.isTTY === true, err: process.stderr.isTTY === true },
    servesKits: servesKits(),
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

/** A result as one JSON document: what --json prints, and what an MCP tool call returns. */
export function resultBody(r: Result): Record<string, unknown> {
  const untrusted = untrustedPaths({ data: r.data });
  return { ok: true, command: r.command, data: r.data, ...(untrusted.length ? { untrusted } : {}), ...(r.human ? { human: r.human } : {}), ...nextMember(r.next) };
}

/** A failure as one JSON document: what --json prints, and what an MCP tool call returns. */
/**
 * A network stop whose step is the person's: a proxy or a firewall refused it, or this machine could not check the
 * certificate. The same command again meets the same wall, so it is never retry safe, whatever its code says.
 */
const personsWall = (e: CliError): boolean => e.exit === "network" && (e.data?.cause === "proxy" || e.data?.cause === "tls");

export function errorBody(command: string, e: CliError): Record<string, unknown> {
  const error = { code: e.code, message: e.message, hint: e.hint ?? null, exit: EXIT[e.exit], retry_safe: retrySafe(e.code) && !personsWall(e), ...(e.data ? { data: e.data } : {}) };
  const untrusted = untrustedPaths({ error: { data: e.data } });
  return { ok: false, command, error, ...(untrusted.length ? { untrusted } : {}), ...(e.human ? { human: e.human } : {}), ...nextMember(e.next) };
}

export function emit(io: Io, r: Result): number {
  if (io.json) io.out(JSON.stringify(resultBody(r)));
  else io.out(paintLines([r.text ?? JSON.stringify(r.data, null, 2), ...(r.human ? humanLines(r.human, io.tty?.out === true) : []), ...(r.tail ?? [])].join("\n"), colourOn(io.tty?.out === true)));
  return EXIT[r.exit ?? "ok"];
}

/** Words only an agent reads: a hint that still holds one after personHint's rewording speaks to an agent. */
const AGENT_WORDS = /\b(?:data|human|error|next)\.[a-z_]|\bthe person\b|--json\b/;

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
 * - Any other hint drops the agent's --json, markdown backticks and a parenthesis naming data.*. Its last sentence, when
 *   it has one, names the support page (core/errors.ts reportTo) after the step. A hint that still speaks to an agent (it names data.*,
 *   human.* or the person), or names a file of this repository, gives way to the code's own sentence for a person
 *   (core/codes.ts, say). An error with no hint gets that sentence too, so every code says what to do next. A
 *   semicolon in a hint becomes a full stop.
 * - A line longer than 78 wraps at spaces, so with emitError's two spaces in it stays within 80 columns (fitHint).
 */
export function personHint(e: CliError, command?: string): string {
  return fitHint(personWords(e, command));
}

/** The widest line of a hint: emitError prints each line two spaces in, so a hint stays within 80 columns. */
const HINT_WIDTH = 78;

/** Words that follow a command in a sentence and are never one of its words or a flag's value ("--new to sign in"). */
const PLAIN_WORDS = new Set(
  "a again an and anyway as at be before but can cannot does first for from has if in instead into is it its may meanwhile must not now on once or so than that the then this to until was when will with".split(" "),
);

/** The lines of other programs a hint may hold, each copied whole from one line. */
const OTHER_LINES = new Set(["docker pull", "pip install", "hf download"]);

/**
 * A hint's words, grouped into the pieces a line may break between. A URL has no space, so it is one piece. A command
 * is one piece too: rightnow (or a path that ends in it) with the NAME=value words before it, its command words, its
 * arguments, its flags and their values, so a person copies it whole from one line. It ends at the first word that
 * ends a clause (a comma or a full stop), or at the first plain word that is none of those. Two rightnow commands joined
 * by && are one line to copy, so one piece.
 */
function hintPieces(text: string): string[] {
  const words = text.split(" ").filter((w) => w !== "");
  const bare = (w: string) => w.replace(/^[("'`]+/, "").replace(/[.,;:!?)"'`]+$/, "");
  const endsClause = (w: string) => /[.,;:!?)]$/.test(w);
  const isCli = (w: string | undefined) => w !== undefined && /(?:^|[\\/])rightnow(?:\.exe)?$/.test(bare(w));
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
      } else if (/^--?[a-z]/.test(w)) {
        [end, flagged, value] = [j, true, !w.includes("=")];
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
 * A hint within 80 columns as emitError prints it. A line of at most 78 stays as it is. A longer line wraps at the
 * spaces between its pieces (hintPieces), every line at the same indent as the first, in the fewest lines, breaking
 * where a reader pauses: after a sentence, else after a clause outside any parenthesis, else evenly, so no line is left
 * with one word. A clause ends a line only when that line holds a third of the width or more: a comma in a list ("time,
 * input_tokens and output_tokens") is no pause. A piece longer than a line (a long URL) stands on a line of its own.
 */
function fitHint(text: string): string {
  return text
    .split("\n")
    .flatMap((line) => {
      if (line.length <= HINT_WIDTH) return [line];
      const indent = /^ */.exec(line)![0];
      const width = HINT_WIDTH - indent.length;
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
function personWords(e: CliError, command?: string): string {
  const own = (e as CliError & { person?: unknown }).person;
  if (typeof own === "string" && own !== "") return own;
  const help = command !== undefined && command !== "help" && /^[a-z]+( [a-z]+)?$/.test(command) ? `Try: rightnow ${command} --help` : null;
  const withHelp = (lines: string[]) => [...lines, ...(help ? [help] : [])].join("\n");
  // A malformed RIGHTNOW_TOKEN is fixed in the environment, not in the command's flags (auth/session.ts current()).
  if (e.code === "usage" && e.message === "RIGHTNOW_TOKEN is not a token.") return "Unset RIGHTNOW_TOKEN, or set a current one.";
  if (!e.hint) return e.code === "usage" && help ? help : ERRORS[e.code].say;
  if (e.hint === "This command takes no flags but --json.") return withHelp(["This command takes no flags."]);
  const flags = /^Flags of this command: (.+)\.$/.exec(e.hint);
  if (flags) {
    // Within 80 columns: a long list wraps with its names under the first one.
    const names = flags[1]!.split(", ").filter((x) => x !== "--json");
    const lines: string[] = [];
    let line = "Flags:";
    names.forEach((f, i) => {
      const piece = ` ${f}${i < names.length - 1 ? "," : ""}`;
      if (line !== "Flags:" && line.length + piece.length > 76) {
        lines.push(line);
        line = `      ${piece}`;
      } else line += piece;
    });
    return withHelp([...lines, line]);
  }
  const like = /^(?:Like this: (.+)\. )?All its flags: (rightnow .+) --help\.$/.exec(e.hint);
  if (like) {
    const example = like[1]?.replace(/ --json$/, "");
    return [...(example === undefined || example === like[2] ? [] : [`Like this: ${example}`]), `Try: ${like[2]} --help`].join("\n");
  }
  if (e.code === "not_in_catalog") {
    const { field, offered: raw } = e.data ?? {};
    const offered: string[] = Array.isArray(raw) ? raw.filter((v) => typeof v === "string" || typeof v === "number").map(String) : [];
    if (typeof field !== "string" || offered.length === 0) return ERRORS.not_in_catalog.say;
    const list = offered.length === 1 ? offered[0] : `${offered.slice(0, -1).join(", ")} or ${offered.at(-1)}`;
    return `It takes --${field} ${list}. Nothing was asked.`;
  }
  const plain = e.hint
    .replace(/ --json\b/g, "")
    .replace(/`/g, "")
    .replace(/ \([^()]*\b(?:data|human|error|next)\.[a-z_][^()]*\)/g, "")
    .replace(/^Nothing (?:changed|was sent)\. Show the person the (?:order|run)'s state: (rightnow run \S+)\.$/, "See where it stands: $1")
    .replace(/^Nothing was downloaded, and there is no kit to pull\. Show the person data\.state from (rightnow run \S+) \(no_gain or failed\)\.$/, "See why: $1")
    .replace(/^Run rightnow runs for your runs\.$/, "Find it with: rightnow runs")
    .replace(/^Check the run id: rightnow runs lists yours\.$/, "Find your runs with: rightnow runs")
    .replace(/; ([a-z])/g, (_, c: string) => `. ${c.toUpperCase()}`);
  if (AGENT_WORDS.test(plain) || /\bcontracts\//.test(plain)) {
    // A trace refused at one row says so: the rest of the file was read.
    return e.code === "trace_invalid" && /^Row \d+:/.test(e.message) ? ERRORS.trace_invalid.say.replace(/the file\.$/, "that row.") : ERRORS[e.code].say;
  }
  return plain;
}

export function emitError(io: Io, command: string, e: CliError): number {
  if (io.json) {
    io.out(JSON.stringify(errorBody(command, e)));
  } else {
    io.err(paintLines(`${marks().failed} ${e.message.replace(/`/g, "")}`, colourOn(io.tty?.err === true)));
    io.err(personHint(e, command).split("\n").map((l) => `  ${l}`).join("\n"));
    const person = e.human ? humanLines(e.human, io.tty?.out === true) : [];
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
 * Bash (it sets MSYSTEM, as installCommand reads it; a coding agent's shell tool can be one), else windows: PowerShell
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
 * argv as one line the shell it is written for runs (lineShell); a <placeholder> stays bare.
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
      if (PLACEHOLDER.test(w)) return w;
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

/**
 * This CLI's own binary, for a line another program runs: its full path when this process is the `rightnow` binary the
 * curl or irm installer put in place (it does not change PATH, and a process manager runs with a small PATH), else
 * `rightnow`. A binary inside node_modules is npm's (npx's cache, a Node version's folder): that path goes away with
 * the cache or the Node version, so the line names the `rightnow` command npm installs.
 */
export function selfBin(execPath: string = process.execPath): string {
  const parts = execPath.split(/[\\/]/);
  const name = parts.at(-1) ?? "";
  return name.startsWith("rightnow") && !parts.includes("node_modules") ? execPath : "rightnow";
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
export function mcpEntry(execPath: string = process.execPath, platform: string = process.platform): McpEntry {
  const bin = selfBin(execPath);
  if (platform === "win32" && bin === "rightnow") {
    return { mcpServers: { rightnow: { command: "cmd", args: ["/d", "/c", "rightnow", "mcp"], env: { NoDefaultCurrentDirectoryInExePath: "1" } } } };
  }
  return { mcpServers: { rightnow: { command: bin, args: ["mcp"] } } };
}

/** A next step for the command `words`: its argv (ending in --json) and the same MCP tool call. */
export function nextStep(words: readonly string[], pos: { name: string; value: string } | null, flags: Record<string, string | true | undefined> = {}): Next {
  const argv = [selfBin(), ...words];
  const args: Record<string, unknown> = {};
  if (pos) {
    argv.push(pos.value);
    args[pos.name] = pos.value;
  }
  for (const [name, v] of Object.entries(flags)) {
    if (v === undefined) continue;
    if (v === true) argv.push(`--${name}`);
    else argv.push(`--${name}`, v);
    args[name] = v;
  }
  argv.push("--json");
  return { argv, tool: `rightnow_${words.join("_")}`, arguments: args };
}

/** A next step as a person types it: its argv (without --json unless kept), written for this machine's shell (commandLine). */
export function nextLine(n: Next, keepJson = false, shell: LineShell = lineShell()): string {
  const argv = !keepJson && n.argv.at(-1) === "--json" ? n.argv.slice(0, -1) : n.argv;
  return commandLine(argv, shell);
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
