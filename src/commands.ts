import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { bool, num, only, req, str, type Parsed } from "./core/args.ts";
import { CliError, usage } from "./core/errors.ts";
import { event, fmt, nextLine, table, type Io, type Next, type Result } from "./core/output.ts";
import { VERSION } from "./core/version.ts";
import { doctor } from "./machine/doctor.ts";
import { importText } from "./trace/import.ts";
import { readWindow, synthesize } from "./trace/metrics.ts";
import { pathArg, positional, readTraceFile, traceNext } from "./core/files.ts";
import { REMOTE_COMMANDS } from "./remote.ts";
import { RECORD_COMMAND } from "./trace/record.ts";
import { KIT_COMMANDS } from "./kit/run.ts";
import { UPDATE_COMMAND } from "./kit/update.ts";
import { COLUMNS, summarize, type Trace } from "./trace/trace.ts";

/**
 * Every command, once. The terminal (main.ts) and the MCP server (mcp.ts) both run these, so an agent that calls a
 * tool gets exactly what a person gets from the command, as the same JSON.
 */

export interface Param {
  name: string;
  type: "string" | "number" | "boolean";
  description: string;
  enum?: readonly string[];
  required?: boolean;
  /** The first command word after the command's own words, instead of a --flag. */
  positional?: boolean;
}

export interface Command {
  words: readonly string[];
  summary: string;
  params: readonly Param[];
  booleans?: readonly string[];
  /** MCP: a tool that only reads; the agent's host may run it without asking. */
  readOnly: boolean;
  /** MCP: a tool that installs, starts or stops something on the machine; the host must ask the person first. */
  changesMachine?: boolean;
  run(p: Parsed, io: Io): Promise<Result>;
}

const MAX_INPUT = 2 * 1024 * 1024 * 1024;

/** Written next to its final name, then renamed: a reader never sees half a file. Refuses to overwrite unless asked. */
function writeOut(path: string, body: string, force: boolean): string {
  const full = resolve(path);
  if (existsSync(full) && !force) throw new CliError("exists", `${basename(full)} already exists.`, "refused", "Pass --force to replace it.");
  const tmp = join(dirname(full), `.${basename(full)}.${process.pid}.tmp`);
  writeFileSync(tmp, body, { mode: 0o644 });
  renameSync(tmp, full);
  return full;
}

function serialize(t: Trace): string {
  // One row a line keeps a large trace readable with head and diff.
  const head = { ...t, rows: undefined };
  const lines = t.rows.map((r) => "    " + JSON.stringify(r));
  const top = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  return `${top},\n  "rows": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

/** What to run after a trace is written, in a person's words. */
function traceNextText(where: string): { next: Next[]; text: string } {
  const next = traceNext(where);
  return { next, text: `\n\nCheck what would be sent: ${nextLine(next[0]!)}\nThen send it to a run that has not started: ${nextLine(next[1]!)}` };
}

function traceText(t: Trace, where: string | null): string {
  const s = summarize(t);
  const lines = [
    where ? `Trace written: ${where}` : "Trace",
    `  ${fmt(s.requests)} requests over ${fmt(s.duration_s)} s (${fmt(s.rate_per_s)} a second), source ${t.source}, arrivals ${t.arrivals}, token counts from ${t.counts === "engine" ? "the engine" : "an estimate"}.`,
    "",
    table(["tokens", "p50", "p90", "p99", "max"], [
      ["input", s.input_tokens.p50, s.input_tokens.p90, s.input_tokens.p99, s.input_tokens.max],
      ["output", s.output_tokens.p50, s.output_tokens.p90, s.output_tokens.p99, s.output_tokens.max],
    ]),
    "",
    `  cached input ${fmt(s.cached_share * 100)}%, streamed ${fmt(s.stream_share * 100)}%, ${fmt(s.sessions)} conversations, ${fmt(s.prefix_groups)} shared prefixes.`,
  ];
  return lines.join("\n");
}

export const COMMANDS: Command[] = [
  {
    words: ["version"],
    summary: "Print the CLI's version.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      return { command: "version", data: { version: VERSION }, text: `rightnow ${VERSION}` };
    },
  },
  {
    words: ["doctor"],
    summary: "Read this machine: GPU, driver, which GPUs are in use (free_gpus), engine, systemd, disk, user. Sends nothing.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      const r = doctor();
      const text = ["This machine (nothing was sent)", "", table(["check", "state", "value", "why"], r.checks.map((c) => [c.id, c.state, c.value === null ? null : String(c.value), c.why]))].join("\n");
      return { command: "doctor", data: r, text };
    },
  },
  {
    words: ["trace", "import"],
    summary: "Make a trace from your own request log (JSONL or CSV). Prompts in the log are never read further or copied.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The log file: one request a line (JSONL), or a CSV with a header." },
      { name: "out", type: "string", required: true, description: "Where to write the trace (rightnow-trace.v1 JSON)." },
      { name: "format", type: "string", enum: ["jsonl", "csv"], description: "jsonl (default) or csv." },
      { name: "counts", type: "string", enum: ["engine", "estimated"], description: "engine (default): the token counts are the engine's usage numbers; estimated: counted another way." },
      { name: "engine", type: "string", enum: ["vllm", "sglang", "other", "unknown"], description: "The engine that served the log (default unknown)." },
      { name: "force", type: "boolean", description: "Replace --out if it exists." },
    ],
    booleans: ["force"],
    readOnly: false,
    async run(p) {
      only(p, ["out", "format", "counts", "engine", "force"]);
      const file = resolve(pathArg(positional(p, 2, "log file")));
      if (!existsSync(file)) throw new CliError("not_found", "That log file does not exist.", "not_found");
      if (statSync(file).size > MAX_INPUT) throw new CliError("input_too_big", "The log file is larger than 2 GB. Split it by time first.", "refused");
      const format = (str(p, "format") ?? (file.toLowerCase().endsWith(".csv") ? "csv" : "jsonl")) as "jsonl" | "csv";
      if (format !== "jsonl" && format !== "csv") throw usage("--format must be jsonl or csv.");
      const counts = (str(p, "counts") ?? "engine") as "engine" | "estimated";
      if (counts !== "engine" && counts !== "estimated") throw usage("--counts must be engine or estimated.");
      const engine = (str(p, "engine") ?? "unknown") as Trace["engine"];
      if (!["vllm", "sglang", "other", "unknown"].includes(engine)) throw usage("--engine must be vllm, sglang, other or unknown.");
      const out = pathArg(req(p, "out", "where to write the trace"));
      const { trace, skipped } = importText(readFileSync(file, "utf8"), { format, counts, engine });
      const where = writeOut(out, serialize(trace), bool(p, "force"));
      const after = traceNextText(where);
      const text = traceText(trace, where) + (skipped > 0 ? `\n  ${fmt(skipped)} lines had no time or token counts and were left out.` : "") + after.text;
      return { command: "trace import", data: { file: where, skipped, summary: summarize(trace) }, text, next: after.next };
    },
  },
  {
    words: ["trace", "metrics"],
    summary: "Make a trace from the engine's own /metrics page over a window, with no change to serving (vLLM).",
    params: [
      { name: "url", type: "string", required: true, description: "The engine's metrics page, for example http://127.0.0.1:8000/metrics." },
      { name: "seconds", type: "number", description: "How long to watch, 30 to 86400 (default 600)." },
      { name: "out", type: "string", required: true, description: "Where to write the trace." },
      { name: "force", type: "boolean", description: "Replace --out if it exists." },
    ],
    booleans: ["force"],
    readOnly: false,
    async run(p, io) {
      only(p, ["url", "seconds", "out", "force"]);
      const seconds = num(p, "seconds", 30, 86_400) ?? 600;
      const out = pathArg(req(p, "out", "where to write the trace"));
      if (existsSync(resolve(out)) && !bool(p, "force")) throw new CliError("exists", `${basename(out)} already exists.`, "refused", "Pass --force to replace it.");
      const url = req(p, "url", "the engine's metrics page");
      // Once the first read answered: under --json (and over MCP) one event says the watch runs, so an agent does not
      // take the quiet minutes for a hang.
      const w = await readWindow(url, seconds, (s) => {
        event(io, { event: "watching", url, seconds: s });
        if (!io.json) io.err(`Watching the engine's metrics for ${s} s (nothing is changed or sent)...`);
      }, io.signal);
      const trace = synthesize(w);
      const where = writeOut(out, serialize(trace), bool(p, "force"));
      const after = traceNextText(where);
      return { command: "trace metrics", data: { file: where, summary: summarize(trace) }, text: traceText(trace, where) + "\n  Arrivals are drawn to match the measured rate (the trace says synthetic)." + after.text, next: after.next };
    },
  },
  RECORD_COMMAND,
  {
    words: ["trace", "check"],
    summary: "Check a trace file against the contract (rightnow-trace.v1).",
    params: [{ name: "file", type: "string", positional: true, required: true, description: "The trace file." }],
    readOnly: true,
    async run(p) {
      only(p, []);
      const t = readTraceFile(positional(p, 2, "trace file"));
      return { command: "trace check", data: { valid: true, summary: summarize(t) }, text: "The trace meets the contract.\n" + traceText(t, null) };
    },
  },
  {
    words: ["trace", "show"],
    summary: "Show everything a trace would send: its fields and its first rows.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The trace file." },
      { name: "rows", type: "number", description: "How many rows to print (default 10)." },
    ],
    readOnly: true,
    async run(p) {
      only(p, ["rows"]);
      const t = readTraceFile(positional(p, 2, "trace file"));
      const n = num(p, "rows", 0, 10_000) ?? 10;
      const fields = { schema: t.schema, source: t.source, arrivals: t.arrivals, counts: t.counts, engine: t.engine, created_utc: t.created_utc, cli_version: t.cli_version, duration_s: t.duration_s };
      const text = [
        "This is everything the trace sends: these fields, then one row of 8 whole numbers a request. No text.",
        "",
        table(["field", "value"], Object.entries(fields).map(([k, v]) => [k, String(v)])),
        "",
        table([...COLUMNS], t.rows.slice(0, n)),
        t.rows.length > n ? `... ${fmt(t.rows.length - n)} more rows of the same 8 numbers.` : "",
      ].join("\n");
      return { command: "trace show", data: { fields, columns: COLUMNS, rows: t.rows.slice(0, n), total_rows: t.rows.length }, text };
    },
  },
  ...REMOTE_COMMANDS,
  ...KIT_COMMANDS,
  UPDATE_COMMAND,
];

export function find(words: readonly string[]): { cmd: Command; used: number } | null {
  let best: { cmd: Command; used: number } | null = null;
  for (const cmd of COMMANDS) {
    if (cmd.words.every((w, i) => words[i] === w) && (!best || cmd.words.length > best.used)) best = { cmd, used: cmd.words.length };
  }
  return best;
}

/**
 * One example line per command, as a person or an agent types it. A <placeholder> stands for a value of theirs (a run
 * id, a kit id, the model's folder).
 */
const EXAMPLES: Readonly<Record<string, string>> = {
  version: "rightnow version --json",
  doctor: "rightnow doctor --json",
  "trace import": "rightnow trace import requests.jsonl --out trace.json",
  "trace metrics": "rightnow trace metrics --url http://127.0.0.1:8000/metrics --seconds 600 --out trace.json",
  "trace record": "rightnow trace record --upstream http://127.0.0.1:8000 --listen 127.0.0.1:8001 --seconds 3600 --out trace.json",
  "trace check": "rightnow trace check trace.json",
  "trace show": "rightnow trace show trace.json --rows 20",
  login: "rightnow login",
  logout: "rightnow logout",
  whoami: "rightnow whoami --json",
  runs: "rightnow runs --json",
  run: "rightnow run <run id> --json",
  "trace upload": "rightnow trace upload trace.json --run <run id> --dry-run",
  "kit pull": "rightnow kit pull <run id> --dir /srv/kits --json",
  "kit check": "rightnow kit check /srv/kits/kit-<kit id> --json",
  "kit warm": "rightnow kit warm /srv/kits/kit-<kit id> --model <model folder> --json",
  "kit serve": "rightnow kit serve /srv/kits/kit-<kit id> --model <model folder>",
  "kit verify": "rightnow kit verify /srv/kits/kit-<kit id> --model <model folder> --json",
  "kit rollback": "rightnow kit rollback /srv/kits/kit-<kit id> --model <model folder>",
  update: "rightnow update /srv/kits/kit-<kit id> --model <model folder> --check",
};

export function exampleOf(cmd: Command): string | null {
  return EXAMPLES[cmd.words.join(" ")] ?? null;
}

/** The commands under a first word that is not a command itself (`kit`, `trace`). */
export function groupOf(word: string): Command[] {
  return COMMANDS.filter((c) => c.words.length > 1 && c.words[0] === word);
}

/** One command for `--help --json`: its words, summary, params and example. */
export function helpEntry(c: Command) {
  return {
    words: [...c.words],
    summary: c.summary,
    params: c.params.map((p) => ({ name: p.name, type: p.type, required: p.required === true, positional: p.positional === true, enum: p.enum ? [...p.enum] : null, description: p.description })),
    example: exampleOf(c),
  };
}

const MCP_SUMMARY = "Serve these commands as tools to a coding agent over MCP (stdio).";

/** Help as a result: the text for a person, the commands as JSON under --json. */
export function helpResult(cmds: readonly Command[], text: string): Result {
  return { command: "help", data: { version: VERSION, commands: cmds.map(helpEntry), ...(cmds.length === COMMANDS.length ? { mcp: { words: ["mcp"], summary: MCP_SUMMARY } } : {}) }, text };
}

export function helpText(): string {
  const width = Math.max(...COMMANDS.map((c) => c.words.join(" ").length));
  return [
    `rightnow ${VERSION}: trace your traffic, then pull, serve and verify an optimization kit on your own GPUs.`,
    "",
    "Commands:",
    ...COMMANDS.map((c) => `  ${c.words.join(" ").padEnd(width)}  ${c.summary}`),
    `  ${"mcp".padEnd(width)}  ${MCP_SUMMARY}`,
    "",
    "Add --json to any command for one JSON document on stdout.",
    "Help on one command: rightnow <command> --help",
  ].join("\n");
}

/** `rightnow kit --help`: the commands under one first word. */
export function groupHelp(word: string): string {
  const group = groupOf(word);
  const width = Math.max(...group.map((c) => c.words.join(" ").length));
  return [
    `rightnow ${word} <${group.map((c) => c.words[1]).join("|")}>`,
    "",
    "Commands:",
    ...group.map((c) => `  ${c.words.join(" ").padEnd(width)}  ${c.summary}`),
    "",
    `Help on one command: rightnow ${group[0]!.words.join(" ")} --help`,
  ].join("\n");
}

export function commandHelp(cmd: Command): string {
  const positionals = cmd.params.filter((x) => x.positional);
  const pos = positionals.map((x) => `<${x.name}>`);
  const flags = cmd.params.filter((x) => !x.positional);
  const example = exampleOf(cmd);
  return [
    `rightnow ${[...cmd.words, ...pos].join(" ")}${flags.length ? " [flags]" : ""}`,
    "",
    cmd.summary,
    ...(positionals.length ? ["", "Arguments:", ...positionals.map((x) => `  <${x.name}>  ${x.description}`)] : []),
    "",
    "Flags:",
    ...flags.map((f) => `  --${f.name}${f.type === "boolean" ? "" : ` <${f.enum ? f.enum.join("|") : f.type}>`}${f.required ? " (required)" : ""}  ${f.description}`),
    "  --json  One JSON document on stdout.",
    ...(example ? ["", `Example: ${example}`] : []),
  ].join("\n");
}
