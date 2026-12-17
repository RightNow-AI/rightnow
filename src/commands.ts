import { DEPLOY_COMMAND } from "./kit/deploy.ts";
import { installCommand } from "./api/client.ts";
import { bool, num, only, req, str, type Parsed } from "./core/args.ts";
import { CliError, usage } from "./core/errors.ts";
import { event, fmt, table, type Io, type Result } from "./core/output.ts";
import { VERSION } from "./core/version.ts";
import { GUIDE, GUIDE_STEPS, GUIDE_URL, guideStep, START_PROMPT } from "./agent/text.ts";
import { checkGuide, GUIDE_SHA256 } from "./agent/check.ts";
import { doctor } from "./machine/doctor.ts";
import { isModelId } from "./machine/hf.ts";
import { doctorText, readyFor, readyText } from "./machine/ready.ts";
import { importFile } from "./trace/import.ts";
import { readWindow, synthesize } from "./trace/metrics.ts";
import { freshOut, pathArg, positional, readTraceFile, regularFile, serializeTrace, traceNext, traceNextText, writeOutFile } from "./core/files.ts";
import { REMOTE_COMMANDS, uploadSize, uploadSizeText } from "./remote.ts";
import { TARGET_MS_MAX } from "./one-job.ts";
import { RECORD_COMMAND } from "./trace/record.ts";
import { BENCH_COMMAND } from "./bench/bench.ts";
import { DETECT_COMMAND } from "./detect/detect.ts";
import { LOGS_COMMAND } from "./logs/logs.ts";
import { SETUP_AGENT_COMMAND } from "./setup/agent.ts";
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
  /** Its name in an MCP tool call, when that is not the flag's own name (mcp.ts argName). */
  tool?: string;
  /** false: a terminal flag only, never an MCP tool argument (kit serve --run: a tool call that never returns would hang the agent). */
  mcp?: false;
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
  /**
   * MCP: a tool that reaches beyond this machine (openWorldHint): it asks RightNow for something on the person's behalf
   * (an order), beyond reading what is theirs, or it reaches the address its call names (an engine anywhere).
   */
  sendsOut?: boolean;
  /**
   * MCP: a tool whose act ends something on RightNow's side for good (a run withdrawn or stopped), so it stays marked
   * destructive. Over MCP it never does it: only the person ends a run, and the tool answers end_needs_person with the run
   * page, nothing sent (remote.ts endByPerson).
   */
  ends?: boolean;
  /** Runs only from the person's own shell, and is never an MCP tool (it changes another program's settings). */
  shellOnly?: boolean;
  /** Hands the words after `--` on to the engine as they are (kit serve, kit rollback). Every other command refuses them (main.ts). */
  engineArgs?: true;
  run(p: Parsed, io: Io): Promise<Result>;
}

const MAX_INPUT = 2 * 1024 * 1024 * 1024;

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
      // A person also reads how to update rightnow itself. The bare --version stays one line (main.ts): installers read it.
      return { command: "version", data: { version: VERSION }, text: `rightnow ${VERSION}\nTo update: ${installCommand()}` };
    },
  },
  {
    words: ["doctor"],
    summary: "Read this machine: GPU, driver, which GPUs are in use (free_gpus), engine, systemd, disk, user. Sends nothing. Each check in data.checks reads pass, warn or fail in result: fail stops a kit on this machine, warn is worth a look. Two more checks come only when they have something to say: agent_skill, the RightNow skill in Claude Code's folder (a warn when an older rightnow wrote it), and bun_env, the variables Bun reads before rightnow starts (named, never their value). With --for <org/name>, it also says whether this machine is ready for that model: data.for.verdict is ready or fix_first, and data.for.fix_first names the one thing to fix first.",
    params: [
      {
        name: "for",
        type: "string",
        description: "A Hugging Face model id (org/name). Reads, on this machine only: its weights in the Hugging Face cache (HF_HUB_CACHE, else HF_HOME/hub, else ~/.cache/huggingface/hub), config.json and the safetensors files, the free disk (at least 50 GB on the cache's disk and the home folder's), the GPUs and how many are free, and the engine. Nothing goes over the network.",
      },
    ],
    readOnly: true,
    async run(p) {
      only(p, ["for"]);
      const model = str(p, "for");
      // The id names a folder in the cache, so it is checked strictly first, and never echoed when it is refused.
      if (model !== undefined && !isModelId(model)) throw usage("--for takes a Hugging Face model id like org/name.", "Give it as the model page names it, for example: rightnow doctor --for Qwen/Qwen3-8B");
      const r = await doctor();
      const head = doctorText(r);
      if (model === undefined) return { command: "doctor", data: r, text: head };
      const ready = readyFor(model, r);
      return { command: "doctor", data: { ...r, for: ready }, text: `${head}\n\n${readyText(ready)}` };
    },
  },
  BENCH_COMMAND,
  DETECT_COMMAND,
  {
    words: ["guide"],
    summary: "The guide for a coding agent (its steps, install lines and report) and the prompt a person pastes into one. Sends nothing. With --check, it reads the guide at guide_url and says whether it is this release's, byte for byte.",
    params: [
      {
        name: "check",
        type: "boolean",
        description: "Read the guide RightNow's site serves at guide_url and compare its sha256 with this release's guide (data.release_sha256, the hash the signed SHA256SUMS lists for agent-guide.md). Ends with error.code guide_differs when they differ. Reads one page, sends nothing about this machine.",
      },
      {
        name: "step",
        type: "number",
        description: `Only the guide's rules and one step, 1 to ${GUIDE_STEPS}, to read that step again in a small call (the report comes with the last step). Under --json, data.guide holds that part, data.step names the step and data.prompt is null.`,
      },
    ],
    booleans: ["check"],
    readOnly: true,
    async run(p, io) {
      only(p, ["check", "step"]);
      const step = num(p, "step", 1, GUIDE_STEPS);
      if (step !== undefined) {
        if (!Number.isInteger(step)) throw usage(`--step takes a whole step number, 1 to ${GUIDE_STEPS}.`);
        if (bool(p, "check")) throw usage("--step and --check do not go together.", "Check the whole guide with rightnow guide --check --json, then read one step with rightnow guide --step N --json.");
        const part = guideStep(step)!;
        return { command: "guide", data: { guide: part, prompt: null, guide_url: GUIDE_URL, guide_sha256: GUIDE_SHA256, step }, text: part.trimEnd() };
      }
      if (bool(p, "check")) {
        const c = await checkGuide(process.env, io.signal);
        return { command: "guide", data: c, text: `The guide at ${c.guide_url} is this release's guide (sha256 ${c.release_sha256}).` };
      }
      // A person reads the prompt to paste, and the agent it starts reads the guide itself (--json, or guide_url).
      const text = `Paste this into your coding agent:\n\n${START_PROMPT.trimEnd()}\n\nThe agent reads the guide itself: rightnow guide --json, or ${GUIDE_URL}.`;
      return { command: "guide", data: { guide: GUIDE, prompt: START_PROMPT, guide_url: GUIDE_URL, guide_sha256: GUIDE_SHA256 }, text };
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
    async run(p, io) {
      only(p, ["out", "format", "counts", "engine", "force"]);
      const { full: file, size } = regularFile(positional(p, 2, "log file"), "log file");
      if (size > MAX_INPUT) throw new CliError("input_too_big", "The log file is larger than 2 GB. Split it by time first.", "refused");
      // Never opened: a pipe stats as a file of 0 bytes too.
      if (size === 0) throw new CliError("trace_empty", "The log file is empty.", "refused", "Name the log that holds the requests, one a line (see `rightnow trace import --help`).");
      const format = (str(p, "format") ?? (file.toLowerCase().endsWith(".csv") ? "csv" : "jsonl")) as "jsonl" | "csv";
      if (format !== "jsonl" && format !== "csv") throw usage("--format must be jsonl or csv.");
      const counts = (str(p, "counts") ?? "engine") as "engine" | "estimated";
      if (counts !== "engine" && counts !== "estimated") throw usage("--counts must be engine or estimated.");
      const engine = (str(p, "engine") ?? "unknown") as Trace["engine"];
      if (!["vllm", "sglang", "other", "unknown"].includes(engine)) throw usage("--engine must be vllm, sglang, other or unknown.");
      const out = freshOut(pathArg(req(p, "out", "where to write the trace")), bool(p, "force"));
      const { trace, skipped } = await importFile(file, { format, counts, engine }, io.signal);
      const where = writeOutFile(out, serializeTrace(trace), { force: bool(p, "force") });
      // Said up front, never refused: a shorter window of the same log makes a trace that fits.
      const upload = uploadSize(trace);
      const after = traceNextText(where, !upload.too_big);
      const text = traceText(trace, where) + (skipped > 0 ? `\n  ${fmt(skipped)} lines had no time or token counts and were left out.` : "") + uploadSizeText(upload, trace.source) + after.text;
      return { command: "trace import", data: { file: where, skipped, summary: summarize(trace), upload }, text, next: after.next };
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
    // It reads the metrics page its call names, beyond this machine (an MCP host reads it as openWorldHint).
    sendsOut: true,
    async run(p, io) {
      only(p, ["url", "seconds", "out", "force"]);
      const seconds = num(p, "seconds", 30, 86_400) ?? 600;
      const out = pathArg(req(p, "out", "where to write the trace"));
      const full = freshOut(out, bool(p, "force"));
      const url = req(p, "url", "the engine's metrics page");
      // Once the first read answered: under --json (and over MCP) one event says the watch runs, so an agent does not
      // take the quiet minutes for a hang.
      const w = await readWindow(url, seconds, (s) => {
        event(io, { event: "watching", url, seconds: s });
        if (!io.json) io.err(`Watching the engine's metrics for ${s} s (nothing is changed or sent)...`);
      }, io.signal);
      const trace = synthesize(w);
      // A watch that took its whole window is never lost to a file made at --out meanwhile: it is kept beside it.
      const where = writeOutFile(full, serializeTrace(trace), { force: bool(p, "force"), keep: { noun: "trace", next: traceNext } });
      const after = traceNextText(where);
      return { command: "trace metrics", data: { file: where, summary: summarize(trace) }, text: traceText(trace, where) + "\n  Arrivals are drawn to match the measured rate (the trace says synthetic)." + after.text, next: after.next };
    },
  },
  RECORD_COMMAND,
  {
    words: ["trace", "check"],
    summary: "Check a trace file against the contract (rightnow-trace.v1), and whether it fits one upload (data.upload).",
    params: [{ name: "file", type: "string", positional: true, required: true, description: "The trace file." }],
    readOnly: true,
    async run(p) {
      only(p, []);
      const t = readTraceFile(positional(p, 2, "trace file"));
      const upload = uploadSize(t);
      return { command: "trace check", data: { valid: true, summary: summarize(t), upload }, text: "The trace meets the contract.\n" + traceText(t, null) + uploadSizeText(upload, t.source) };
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
  LOGS_COMMAND,
  ...KIT_COMMANDS,
  DEPLOY_COMMAND,
  UPDATE_COMMAND,
  SETUP_AGENT_COMMAND,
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
  bench: "rightnow bench --url http://127.0.0.1:8000 --model <served model name>",
  detect: "rightnow detect --url http://127.0.0.1:8000 --json",
  guide: "rightnow guide --json",
  "trace import": "rightnow trace import requests.jsonl --out trace.json",
  "trace metrics": "rightnow trace metrics --url http://127.0.0.1:8000/metrics --seconds 600 --out trace.json",
  "trace record": "rightnow trace record --upstream http://127.0.0.1:8000 --listen 127.0.0.1:8001 --seconds 3600 --out trace.json",
  "trace check": "rightnow trace check trace.json",
  "trace show": "rightnow trace show trace.json --rows 20",
  login: "rightnow login",
  logout: "rightnow logout",
  whoami: "rightnow whoami --json",
  catalog: "rightnow catalog --json",
  check: "rightnow check Qwen/Qwen3-8B --gpu b200 --count 1 --json",
  optimize: "rightnow optimize Qwen/Qwen3-8B --gpu b200 --count 1 --json",
  withdraw: "rightnow withdraw <run id>",
  stop: "rightnow stop <run id>",
  runs: "rightnow runs --json",
  run: "rightnow run <run id> --wait --until done --json",
  logs: "rightnow logs <run id> --follow --json",
  "trace upload": "rightnow trace upload trace.json --run <run id> --dry-run",
  "kit pull": "rightnow kit pull <run id> --dir /srv/kits --json",
  "kit check": "rightnow kit check /srv/kits/kit-<kit id> --json",
  "kit warm": "rightnow kit warm /srv/kits/kit-<kit id> --model <model folder> --json",
  "kit serve": "rightnow kit serve /srv/kits/kit-<kit id> --model <model folder>",
  deploy: "rightnow deploy <run id> --json",
  "kit verify": "rightnow kit verify /srv/kits/kit-<kit id> --model <model folder> --json",
  "kit rollback": "rightnow kit rollback /srv/kits/kit-<kit id> --model <model folder>",
  "kit manifest": "rightnow kit manifest /srv/kits/kit-<id> --image <image@sha256> > kit.yaml",
  update: "rightnow update /srv/kits/kit-<kit id> --model <model folder> --check",
  "setup agent": "rightnow setup agent",
};

export function exampleOf(cmd: Command): string | null {
  return EXAMPLES[cmd.words.join(" ")] ?? null;
}

/**
 * A usage error with no hint of its own (a missing or extra argument) names this command's own line, never the generic
 * "rightnow <command> --help": `Like this: rightnow run <run id> --wait. All its flags: rightnow run --help.`
 */
export function withUsage(e: CliError, cmd: Command): CliError {
  if (e.code !== "usage" || e.hint) return e;
  const words = `rightnow ${cmd.words.join(" ")}`;
  // A command that ends a run (stop, withdraw) shows no line to run: only the person ends a run.
  const example = cmd.ends === true ? null : exampleOf(cmd);
  const hint = `${example ? `Like this: ${example}. ` : ""}All its flags: ${words} --help.`;
  return new CliError(e.code, e.message, e.exit, hint, { next: e.next, data: e.data, human: e.human });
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

export const MCP_SUMMARY = "Serve these commands as tools to a coding agent over MCP (stdio).";
/** `rightnow mcp --config`, in help and the catalog. */
export const MCP_CONFIG = "Print the MCP entry for an agent's host, then exit. Starts no server. It names this binary by its full path, or from npm the rightnow command (on Windows through cmd).";

/**
 * `rightnow --help`: Usage and one indented line, named groups with one short line each, and a family of commands (kit,
 * trace, setup) as one entry whose own --help lists its members. Onboarding holds the first step only (setup), and the
 * sign-in and the guide sit under Configuration. The long sentences stay in
 * `--help --json`, the MCP tools and the catalog, where an agent reads them. Every command's first word is in exactly
 * one group (tests/cli.test.ts checks it).
 */
export const HELP_GROUPS: readonly { title: string; items: readonly (readonly [string, string])[] }[] = [
  { title: "Commands", items: [
    ["check", "Check a model: At most, and any reason it cannot start."],
    ["optimize", "Ask RightNow to optimize a Hugging Face model."],
    ["catalog", "The GPU types and counts a run can be asked on."],
    ["deploy", "Take a paid kit to ready to serve on this machine."],
  ] },
  { title: "Runs", items: [
    ["runs", "List your runs."],
    ["run", "Show one run: its state, result and page. --watch follows it."],
    ["logs", "Show what a run is doing. --follow streams it."],
    ["withdraw", "Withdraw a run that has not started."],
    ["stop", "Print the run page, where a run is stopped."],
  ] },
  { title: "Kits", items: [
    ["kit", "Pull, check, warm, verify, serve or roll back a kit."],
    ["update", "Take the newest kit of the run you serve."],
  ] },
  { title: "Measure", items: [
    ["doctor", "Read this machine: GPUs, driver, engine."],
    ["detect", "Read what serves your model today."],
    ["bench", "Measure the speed your engine serves today."],
    ["trace", "Make, check and send a trace of your traffic."],
  ] },
  { title: "Onboarding", items: [
    ["setup", "Put the RightNow skill in Claude Code and sign in."],
  ] },
  { title: "Configuration", items: [
    ["login", "Sign in through your browser."],
    ["whoami", "Show the workspace this machine is signed in to."],
    ["logout", "Sign out of this machine."],
    ["guide", "Print the prompt to paste into a coding agent."],
    ["mcp", "Serve these commands to a coding agent over MCP."],
    ["version", "Print the CLI's version."],
  ] },
];

/**
 * One command as a person reads it in its own --help and in its group's: one short line (else its line in HELP_GROUPS),
 * a few more where they matter, the name of its argument, and per flag the value it takes ("" for none) and one line, in
 * the order a person reads them. The entries are in the order a person takes the steps, which is the order of a group's
 * list (kit: pull, check, warm, verify, serve, rollback). A sentence about a payment, a price or a measure is the
 * command's own, word for word. --help --json, the MCP tools and the catalog keep the full summary and descriptions.
 */
interface PersonHelp {
  line?: string;
  more?: string;
  arg?: string;
  flags?: Readonly<Record<string, readonly [string, string]>>;
  /** What a person types, when it is not the agent's example without --json. */
  example?: string;
  /** The Usage line, when the one built from the params leaves out a flag a person must give (check's --count). */
  usage?: string;
}

const WORKSPACE_FLAG = ["SLUG", "The workspace this must run in, by its slug."] as const;
// MODEL here is the environment variable, never the MODEL a command takes (a Hugging Face model id).
const MODEL_DIR_FLAG = ["DIR", "The model's folder (else the MODEL environment variable)."] as const;
// The flag skips the check that keeps a kit off GPUs that serve, so its one caveat stays, word for word.
const UNREAD_GPUS_FLAG = ["", "Start even when this machine's GPU use could not be read.\nPass it only when no engine serves on these GPUs."] as const;
const ORDER_FLAGS = {
  gpu: ["KIND", "GPU type, such as b200, or here for this machine's.\nUp to four, comma separated."],
  count: ["N", "How many GPUs of that type.\nNeeded unless each --gpu entry has its own,\nsuch as --gpu b200:1,h200:2."],
  "target-ms": ["MS", `The target, with --at-load: the ms a token a user should see (0.1 to ${TARGET_MS_MAX}).\nAn input and a stop rule, never a promise.`],
  "at-load": ["N", "With --target-ms: requests at once (1 to 256)."],
  "yours-today": ["FILE", "A file rightnow bench wrote, sent as Yours today.\nNever called stock and never used for a price."],
  "today-gpu": ["KIND:N", "The GPUs of --yours-today (default: first --gpu)."],
  "today-engine": ["NAME", "The engine of --yours-today, as rightnow detect reads it."],
  "today-engine-version": ["V", "That engine's version, as rightnow detect reads it."],
  preference: ["WORD", "one that rightnow catalog lists, such as speed_per_user."],
  engine: ["NAME", "The kit's engine, such as vllm. Else RightNow picks."],
  "engine-version": ["VERSION", "That engine's version, only with --engine."],
  workspace: WORKSPACE_FLAG,
} as const;
const KIT_RUN_FLAGS = { model: MODEL_DIR_FLAG, run: ["", "Run here even with no terminal, as a process manager does."] } as const;

const PERSON_HELP: Readonly<Record<string, PersonHelp>> = {
  version: {},
  doctor: { more: "Sends nothing.", flags: { for: ["MODEL", "Also say whether this machine is ready for this model (org/name)."] } },
  bench: {
    more: "It loads your engine. Never called stock and never used for a price.",
    flags: {
      url: ["URL", "The engine to measure, such as http://127.0.0.1:8000."],
      model: ["NAME", "The name the engine serves the model under."],
      loads: ["N,N", "Requests at once, comma separated (default 1,8,32)."],
      "input-tokens": ["N", "Words of input per request (default 512)."],
      "output-tokens": ["N", "Output tokens to ask per request (default 256)."],
      requests: ["N", "Requests per load (default 4 times the load, at least 16)."],
      seconds: ["SECONDS", "The most each load runs (default 120)."],
      "api-key-env": ["NAME", "The environment variable that holds the engine's key."],
      out: ["FILE", "Where to write the numbers (rightnow-bench.v1 JSON)."],
      force: ["", "Replace --out if it exists."],
    },
  },
  detect: {
    more: "Reads only, sends nothing.",
    flags: { url: ["URL", "The engine to read, such as http://127.0.0.1:8000."], "api-key-env": ["NAME", "The environment variable that holds the engine's key."] },
  },
  guide: { more: "Sends nothing.", flags: { check: ["", "Check the guide on RightNow's site is this release's."], step: ["N", "Show only the rules and that one step of the guide."] } },
  "trace import": {
    line: "Make a trace from your request log (JSONL or CSV).",
    more: "Prompts in the log are never read further or copied.",
    arg: "LOG_FILE",
    flags: {
      out: ["FILE", "Where to write the trace."],
      format: ["jsonl|csv", "The log's format (default jsonl)."],
      counts: ["engine|estimated", "Where the token counts come from (default engine)."],
      engine: ["NAME", "The log's engine: vllm, sglang, other or unknown."],
      force: ["", "Replace --out if it exists."],
    },
  },
  "trace metrics": {
    line: "Make a trace from the engine's /metrics page (vLLM).",
    more: "Serving does not change.",
    example: "rightnow trace metrics --url http://127.0.0.1:8000/metrics --out trace.json",
    flags: {
      url: ["URL", "The engine's page, such as http://127.0.0.1:8000/metrics."],
      seconds: ["SECONDS", "How long to watch, 30 to 86400 (default 600)."],
      out: ["FILE", "Where to write the trace."],
      force: ["", "Replace --out if it exists."],
    },
  },
  "trace record": {
    line: "Record a trace by passing requests through for a while.",
    more: "Numbers and a few fixed words (timings, token counts, the kind of serving engine), never a prompt or an output.",
    example: "rightnow trace record --upstream http://127.0.0.1:8000 --out trace.json",
    flags: {
      upstream: ["URL", "The engine to record, such as http://127.0.0.1:8000."],
      listen: ["ADDRESS", "Where to listen, loopback only (default 127.0.0.1:8001)."],
      seconds: ["SECONDS", "How long to record, 10 to 86400 (default 3600)."],
      out: ["FILE", "Where to write the trace."],
      force: ["", "Replace --out if it exists."],
    },
  },
  "trace check": { line: "Check a trace against rightnow-trace.v1.", arg: "TRACE_FILE" },
  "trace show": { line: "Show everything a trace would send.", arg: "TRACE_FILE", flags: { rows: ["N", "How many rows to print (default 10)."] } },
  "trace upload": {
    line: "Send a trace to a run that has not started.",
    more: "Check it first with rightnow trace show.",
    arg: "TRACE_FILE",
    flags: { run: ["RUN_ID", "The run to send it to."], "dry-run": ["", "Print what would be sent, and send nothing."] },
  },
  login: {
    more: "A page opens in the browser, and the workspace owner presses Authorize.",
    flags: {
      wait: ["SECONDS", "How long to wait for the owner to press Authorize,\n0 to 900 (default 600).\nA browser sign-in waits at least 60 s."],
      label: ["NAME", "A name for this machine on the Authorize page."],
      new: ["", "Start a new sign-in even when signed in."],
      request: ["", "Also lets this machine ask for one run within 24 hours.\nThe owner authorizes it like any other, and it never pays."],
      device: ["", "Show a code to authorize instead of the browser (SSH)."],
      "no-browser": ["", "Show the sign-in link instead of opening it."],
      workspace: ["SLUG", "The workspace this sign-in must be in."],
    },
  },
  logout: {},
  whoami: {},
  optimize: {
    more: "It only asks: nothing is paid and nothing starts.\nThe workspace owner pays or presses Start on the run's page, and the run starts then.",
    arg: "MODEL",
    flags: ORDER_FLAGS,
    usage: "Usage: rightnow optimize [OPTIONS] MODEL --gpu KIND --count N",
  },
  check: { more: "It shows how the model fits each GPU type, any reason RightNow names,\nand At most. Nothing is stored.", arg: "MODEL", flags: ORDER_FLAGS, usage: "Usage: rightnow check [OPTIONS] MODEL --gpu KIND --count N" },
  catalog: {},
  withdraw: { more: "It ends the run before it starts, and it cannot be undone.", arg: "RUN_ID", flags: { workspace: WORKSPACE_FLAG } },
  stop: { more: "A run is stopped on its run page only. This sends nothing.", arg: "RUN_ID", flags: { workspace: WORKSPACE_FLAG } },
  runs: {},
  run: {
    line: "Show one run: its state, result, kit and page.",
    arg: "RUN_ID",
    flags: {
      watch: ["", "Follow the run until it ends.\nCtrl-C stops following, never the run."],
      wait: ["", "Wait until the run moves, then print it."],
      until: ["done", "With --wait: wait until the run is done."],
      timeout: ["SECONDS", "How long --wait waits (600, or 21600 with --until)."],
      open: ["", "Open the run's page in this computer's browser."],
    },
    example: "rightnow run <run id> --watch",
  },
  logs: {
    line: "Show what a run is doing: its stages, steps and how long is left.",
    more: "Reads only.",
    arg: "RUN_ID",
    flags: {
      follow: ["", "Keep reading as the run posts.\nStops with Ctrl-C (the run goes on)."],
      tail: ["N", "Show only the last N events (default 100)."],
      after: ["CURSOR", "Start after a cursor an earlier call gave back."],
    },
  },
  "kit pull": {
    line: "Download a kit and check its signature and every file.",
    more: "Installs nothing.",
    arg: "RUN_ID",
    flags: { dir: ["DIR", "The folder to put the kit in (default: this folder)."], gpu: ["KIND", "The GPU type whose kit to pull (default: the run's best fit)."] },
  },
  "kit check": {
    line: "Check a pulled kit, and whether it fits this machine.",
    more: "Runs nothing.",
    arg: "KIT_DIR",
    flags: { model: ["DIR", "The folder with the model's weights, to check its revision."] },
  },
  "kit warm": { line: "Run the kit's warm step once, before traffic.", arg: "KIT_DIR", flags: { model: MODEL_DIR_FLAG, "allow-unread-gpus": UNREAD_GPUS_FLAG } },
  "kit verify": {
    line: "Run the kit's verify: the engine without the kit, then with it.",
    more: "Use a GPU that is not serving. Sends nothing unless --post.",
    arg: "KIT_DIR",
    flags: {
      model: MODEL_DIR_FLAG,
      post: ["", "Send the numbers to the run."],
      last: ["", "Show the last result kept here, without measuring again."],
      detach: ["", "Linux only. Run in the background, read it with --last."],
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
    },
  },
  "kit serve": { line: "Run the engine with the kit, in the foreground.", more: "Ctrl-C stops it.", arg: "KIT_DIR [-- ENGINE_ARGS]...", flags: KIT_RUN_FLAGS },
  "kit rollback": { line: "Run the engine as before the kit, in the foreground.", more: "Ctrl-C stops it.", arg: "KIT_DIR [-- ENGINE_ARGS]...", flags: KIT_RUN_FLAGS },
  "kit manifest": {
    line: "Print a Kubernetes Deployment and Service for the kit.",
    more: "Prints only. A pod is ready only while the kit is on. Not walked on a GPU yet.",
    arg: "KIT_DIR",
    flags: {
      image: ["REF", "The engine image by digest: registry/repo@sha256:<64 hex>."],
      name: ["NAME", "The Deployment's and Service's name."],
      namespace: ["NS", "The namespace (default: kubectl's current one)."],
      replicas: ["N", "How many pods, 1 to 64 (default 1)."],
      "kit-claim": ["CLAIM", "The volume claim with the kit folder (default rightnow-kit)."],
      "model-claim": ["CLAIM", "The volume claim with the weights (default rightnow-model)."],
    },
  },
  deploy: {
    more: "Run it again until it is ready. When its verify ends, it sends the numbers to your run. It never stops a server.",
    arg: "RUN_ID",
    flags: {
      dir: ["DIR", "Where the kit lives (default ~/rightnow/<run id>)."],
      model: ["DIR", "The model's folder (default: the one kit check finds)."],
      gpu: ["KIND", "The GPU type to deploy for (default: the run's best fit)."],
      on: ["here|rightnow", "here (default) or rightnow (RightNow GPUs, coming soon)."],
      start: ["", "Start the verified kit, as deploy's ready lines say."],
      yes: ["", "Goes with --start: you said yes to starting the kit."],
      port: ["PORT", "With --start: the port to start the kit on."],
      stop: ["", "Stop the kit deploy started here, and no other process."],
    },
  },
  update: {
    // The install line stays whole on a line of its own, so a person copies it as it is.
    more: `Run it on a GPU that is not serving, or pass --no-verify.\nTo update rightnow itself, run:\n${installCommand()}`,
    arg: "KIT_DIR",
    flags: {
      model: MODEL_DIR_FLAG,
      check: ["", "Only say whether a newer kit exists. Changes nothing."],
      back: ["", "Switch back to the kit used before the last update."],
      "no-verify": ["", "Switch without running the new kit's verify."],
      post: ["", "Send the new kit's verify numbers to the run."],
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
    },
  },
  // Not a command of COMMANDS: main.ts prints its help through commandHelp, with the same Usage and Options.
  mcp: {
    more: "Your agent's host starts it, and talks to it over stdio.",
    flags: { config: ["", MCP_CONFIG] },
    example: "rightnow mcp --config",
  },
  "setup agent": {
    line: "Put the RightNow skill in Claude Code and sign in.",
    more: "It writes no MCP entry and no token. Run it in your own shell.",
    flags: {
      target: ["claude", "The agent to set up (default: the one this runs in)."],
      workspace: ["SLUG", "The workspace to sign in to, when it signs in."],
      "dry-run": ["", "Say what it would change, and change nothing."],
      remove: ["", "Take away the skill it wrote, and nothing else."],
    },
  },
};

/** What a help screen reads of a command: its words, summary and params (`rightnow mcp` is helped the same way). */
type HelpSubject = Pick<Command, "words" | "summary" | "params">;

/** A command's one line for a person: its own, else its line on the top help, else its summary's first sentence. */
function personLine(c: HelpSubject): string {
  const words = c.words.join(" ");
  return PERSON_HELP[words]?.line ?? HELP_GROUPS.flatMap((g) => g.items).find(([name]) => name === words)?.[1] ?? c.summary.split(/(?<=\.) (?=[A-Z])/)[0]!;
}

/** The commands under a first word in the order a person takes them (kit: pull, check, warm, verify, serve, rollback). */
export function groupInOrder(word: string): Command[] {
  const order = Object.keys(PERSON_HELP);
  const at = (c: Command) => {
    const i = order.indexOf(c.words.join(" "));
    return i === -1 ? order.length : i;
  };
  return groupOf(word).sort((a, b) => at(a) - at(b));
}

/** Help as a result: the text for a person, the commands as JSON under --json. */
export function helpResult(cmds: readonly Command[], text: string): Result {
  return { command: "help", data: { version: VERSION, commands: cmds.map(helpEntry), ...(cmds.length === COMMANDS.length ? { mcp: { words: ["mcp"], summary: MCP_SUMMARY } } : {}) }, text };
}

/** The rows every help ends its options with: --json is for agents, a person never needs it. */
const JSON_ROW = ["--json", "One JSON document on stdout, for agents."] as const;
const HELP_ROW = ["-h, --help", "Show this message and exit."] as const;

/** Rows of a key and its line, the keys padded to one column, two spaces in. */
const keyRows = (rows: readonly (readonly [string, string])[]): string[] => {
  const width = Math.max(...rows.map(([k]) => k.length));
  return rows.map(([k, v]) => `  ${k.padEnd(width)}  ${v}`);
};

export function helpText(): string {
  const width = Math.max(...HELP_GROUPS.flatMap((g) => g.items.map(([name]) => name.length)));
  return [
    "Usage: rightnow [OPTIONS] COMMAND [ARGS]...",
    "",
    "  RightNow optimizes your model's kernels. Serve the kit on your own GPUs.",
    // The sign-in that may order, asked for once, up front (rule 5): the check needs none, the run after it does.
    "  Start: rightnow login --request",
    "  Then:  rightnow check ORG/NAME --gpu KIND --count N",
    "         How it fits, At most, and any reason it cannot start.",
    "         rightnow catalog lists each KIND and N.",
    "         On the GPU machine, --gpu here reads its KIND and N.",
    ...HELP_GROUPS.flatMap((g) => ["", `${g.title}:`, ...g.items.map(([name, short]) => `  ${name.padEnd(width)}  ${short}`)]),
    "",
    "Options:",
    ...keyRows([JSON_ROW, ["--human", "Text for a person, even in a coding agent's shell."], ["--version", "Print the version and exit."], HELP_ROW]),
    "",
    "Environment:",
    ...keyRows([
      ["NO_COLOR=1", "No colour."],
      ["RIGHTNOW_NO_BROWSER=1", "Show the sign-in link instead of opening a browser."],
      // One sign-in per folder: a folder of its own for each workspace keeps a sign-in in each.
      ["RIGHTNOW_CONFIG_DIR=PATH", "The sign-in's folder (full path), one per workspace."],
    ]),
  ].join("\n");
}

/** `rightnow kit --help`: Usage, the group's own line, then each command's last word and its one line, in step order. */
export function groupHelp(word: string): string {
  const group = groupInOrder(word);
  const top = HELP_GROUPS.flatMap((g) => g.items).find(([name]) => name === word)?.[1];
  return [
    `Usage: rightnow ${word} COMMAND [ARGS]...`,
    ...(top ? ["", `  ${top}`] : []),
    "",
    "Commands:",
    ...keyRows(group.map((c) => [c.words.slice(1).join(" "), personLine(c)])),
    "",
    `Help on one: rightnow ${group[0]!.words.join(" ")} --help`,
  ].join("\n");
}

/**
 * `rightnow run --help`: Usage with the argument and the flags it needs, the command's line, then one
 * column of options, each line wrapped under its own column within 80, and the example a person types. The agent's
 * summary and descriptions are in --help --json.
 */
export function commandHelp(cmd: HelpSubject): string {
  const person = PERSON_HELP[cmd.words.join(" ")] ?? {};
  const own = person.flags ?? {};
  const order = Object.keys(own);
  const rank = (f: Param) => (order.includes(f.name) ? order.indexOf(f.name) : order.length);
  const flags = cmd.params.filter((x) => !x.positional).sort((a, b) => rank(a) - rank(b));
  const pos = cmd.params.find((x) => x.positional);
  const value = (f: Param) => own[f.name]?.[0] ?? (f.type === "boolean" ? "" : f.enum?.length === 1 ? f.enum[0]! : f.type === "number" ? "N" : f.name.toUpperCase().replace(/-/g, "_"));
  const key = (f: Param) => `--${f.name}${value(f) ? ` ${value(f)}` : ""}`;
  const wrap = (text: string, width: number): string[] =>
    text.split("\n").flatMap((para) => {
      const lines = [""];
      for (const w of para.split(" ")) {
        const last = lines.length - 1;
        if (lines[last] && lines[last]!.length + 1 + w.length > width) lines.push(w);
        else lines[last] = lines[last] ? `${lines[last]} ${w}` : w;
      }
      return lines;
    });
  const rows: (readonly [string, string])[] = [...flags.map((f) => [key(f), own[f.name]?.[1] ?? f.description.split(/(?<=\.) (?=[A-Z])/)[0]!] as const), JSON_ROW, HELP_ROW];
  const width = Math.max(...rows.map(([k]) => k.length));
  const example = person.example ?? EXAMPLES[cmd.words.join(" ")]?.replace(/ --json$/, "");
  return [
    person.usage ?? ["Usage: rightnow", ...cmd.words, "[OPTIONS]", ...(pos ? [person.arg ?? pos.name.toUpperCase()] : []), ...flags.filter((f) => f.required).map(key)].join(" "),
    "",
    ...wrap([personLine(cmd), ...(person.more ? [person.more] : [])].join("\n"), 78).map((l) => `  ${l}`),
    "",
    "Options:",
    ...rows.flatMap(([k, v]) => wrap(v, 80 - 4 - width).map((l, i) => `  ${(i === 0 ? k : "").padEnd(width)}  ${l}`)),
    ...(example ? ["", "Example:", `  ${example}`] : []),
  ].join("\n");
}
