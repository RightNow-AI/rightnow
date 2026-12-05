import { ERRORS, retrySafe } from "./codes.ts";
import { CliError, EXIT, type ExitName } from "./errors.ts";
import { untrustedPaths } from "./untrusted.ts";

/**
 * One result per command. With --json the CLI prints exactly one JSON document on stdout and nothing else, so a coding
 * agent can parse it; without it, a short human text. Progress goes to stderr only: a person's lines in a terminal,
 * and under --json zero or more JSON lines {event, ...} (event() below).
 */

/** One step an agent can take next: the exact command line, and the same step as the MCP tool call. */
export interface Next {
  argv: string[];
  tool: string;
  arguments: Record<string, unknown>;
}

/** The steps only a person takes, as closed words. */
export const HUMAN_ACTIONS = ["approve_terminal", "sign_in", "pay"] as const;
export type HumanAction = (typeof HUMAN_ACTIONS)[number];

/**
 * A step only a person can take (approve this terminal, sign in, pay), printed as `human` beside data or error under
 * --json and over MCP: the one RightNow page to open, the code to type there when there is one, and the exact command
 * the agent runs next to wait for it. The CLI never takes that step itself.
 */
export interface Human {
  action: HumanAction;
  /** The run (the order) a pay block is for. */
  run?: string;
  link: string;
  code?: string;
  /** One sentence for the person, shown word for word: what is theirs to do and where. The CLI's own words. */
  say: string;
  wait_command: string;
}

const HUMAN_WORDS: Record<HumanAction, string> = {
  approve_terminal: "the workspace owner approves this terminal on RightNow's page.",
  sign_in: "this terminal needs a sign-in the workspace owner approves.",
  pay: "the kit is paid on the run's page.",
};

/** A human block as a person reads it in a terminal. */
export function humanLines(h: Human): string[] {
  const run = h.wait_command.replace(/ --json$/, "");
  // No code yet: the error's own hint already says to run the sign-in, which prints the code and the page to approve
  // it on. Under --json the block stays, for the agent to show the person.
  if (h.action === "sign_in" && !h.code) return [];
  return [`For the person: ${HUMAN_WORDS[h.action]}`, `  Open: ${h.link}`, ...(h.code ? [`  Code: ${h.code}`] : []), `  Then run: ${run}`];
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
}

export function processIo(json: boolean): Io {
  return {
    out: (s) => process.stdout.write(s.endsWith("\n") ? s : s + "\n"),
    err: (s) => process.stderr.write(s.endsWith("\n") ? s : s + "\n"),
    json,
  };
}

/** A progress event: to io.onEvent when set, else one JSON line on stderr under --json, else nothing. */
export function event(io: Io, e: AgentEvent): void {
  if (io.onEvent) io.onEvent(e);
  else if (io.json) io.err(JSON.stringify(e));
}

/** A result as one JSON document: what --json prints, and what an MCP tool call returns. */
export function resultBody(r: Result): Record<string, unknown> {
  const untrusted = untrustedPaths({ data: r.data });
  return { ok: true, command: r.command, data: r.data, ...(untrusted.length ? { untrusted } : {}), ...(r.human ? { human: r.human } : {}), ...(r.next ? { next: r.next } : {}) };
}

/** A failure as one JSON document: what --json prints, and what an MCP tool call returns. */
export function errorBody(command: string, e: CliError): Record<string, unknown> {
  const error = { code: e.code, message: e.message, hint: e.hint ?? null, exit: EXIT[e.exit], retry_safe: retrySafe(e.code), ...(e.data ? { data: e.data } : {}) };
  const untrusted = untrustedPaths({ error: { data: e.data } });
  return { ok: false, command, error, ...(untrusted.length ? { untrusted } : {}), ...(e.human ? { human: e.human } : {}), ...(e.next ? { next: e.next } : {}) };
}

export function emit(io: Io, r: Result): number {
  if (io.json) io.out(JSON.stringify(resultBody(r)));
  else io.out([r.text ?? JSON.stringify(r.data, null, 2), ...(r.human ? humanLines(r.human) : []), ...(r.tail ?? [])].join("\n"));
  return EXIT[r.exit ?? "ok"];
}

/** Words only an agent reads: a hint that still holds one after personHint's rewording speaks to an agent. */
const AGENT_WORDS = /\b(?:data|human|error|next)\.[a-z_]|\bthe person\b|--json\b/;

/**
 * An error's hint as a person reads it in a terminal: the agent's --json dropped from the lines it names, and "stop and
 * tell the person: report ..." said to the person as "report ...". A hint that still speaks to an agent (it names
 * data.*, human.* or the person) gives way to the code's own sentence for a person (core/codes.ts, say). An error with
 * no hint gets that sentence too, so every code says what to do next.
 */
export function personHint(e: CliError): string {
  if (!e.hint) return ERRORS[e.code].say;
  const plain = e.hint
    .replace(/ --json\b/g, "")
    .replace(/\bstop and tell the person: report\b/g, "report")
    .replace(/\bStop and tell the person: report\b/g, "Report");
  return AGENT_WORDS.test(plain) ? ERRORS[e.code].say : plain;
}

export function emitError(io: Io, command: string, e: CliError): number {
  if (io.json) {
    io.out(JSON.stringify(errorBody(command, e)));
  } else {
    io.err(`rightnow: ${e.message}`);
    io.err(`  ${personHint(e)}`);
    const person = e.human ? humanLines(e.human) : [];
    if (person.length) io.err(person.join("\n"));
  }
  return EXIT[e.exit];
}

/** A word as a POSIX shell reads it: plain when it can be, else in single quotes. */
export function shellQuote(w: string): string {
  return /^[A-Za-z0-9_./=:,+-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`;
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
 * start, and which outlives npx's cache).
 */
export function mcpEntry(execPath: string = process.execPath): { mcpServers: { rightnow: { command: string; args: string[] } } } {
  return { mcpServers: { rightnow: { command: selfBin(execPath), args: ["mcp"] } } };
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

/** A next step as a person types it: its argv (without --json unless kept), quoted for a POSIX shell, a <placeholder> left bare. */
export function nextLine(n: Next, keepJson = false): string {
  const argv = !keepJson && n.argv.at(-1) === "--json" ? n.argv.slice(0, -1) : n.argv;
  return argv.map((w) => (/^<[a-z ]+>$/.test(w) ? w : shellQuote(w))).join(" ");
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
