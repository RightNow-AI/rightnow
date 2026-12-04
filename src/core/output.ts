import { CliError, EXIT } from "./errors.ts";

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

export interface Result {
  command: string;
  data: unknown;
  /** The human text. When absent, the data is printed as indented JSON. */
  text?: string;
  /** What to run next, printed beside data under --json (and over MCP). */
  next?: Next[];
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
  return { ok: true, command: r.command, data: r.data, ...(r.next ? { next: r.next } : {}) };
}

/** A failure as one JSON document: what --json prints, and what an MCP tool call returns. */
export function errorBody(command: string, e: CliError): Record<string, unknown> {
  const error = { code: e.code, message: e.message, hint: e.hint ?? null, exit: EXIT[e.exit], ...(e.data ? { data: e.data } : {}) };
  return { ok: false, command, error, ...(e.next ? { next: e.next } : {}) };
}

export function emit(io: Io, r: Result): number {
  if (io.json) io.out(JSON.stringify(resultBody(r)));
  else io.out(r.text ?? JSON.stringify(r.data, null, 2));
  return EXIT.ok;
}

export function emitError(io: Io, command: string, e: CliError): number {
  if (io.json) {
    io.out(JSON.stringify(errorBody(command, e)));
  } else {
    io.err(`rightnow: ${e.message}`);
    if (e.hint) io.err(`  ${e.hint}`);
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
