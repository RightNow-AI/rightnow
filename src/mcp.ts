import { COMMANDS, type Command } from "./commands.ts";
import { parse } from "./core/args.ts";
import { CliError, describeUnexpected, usage } from "./core/errors.ts";
import { errorBody, resultBody, type AgentEvent, type Io } from "./core/output.ts";
import { VERSION } from "./core/version.ts";

/**
 * `rightnow mcp`: the same commands as tools for a coding agent, over MCP on stdio (newline-delimited JSON-RPC 2.0).
 * stdout carries protocol messages only; anything for a person goes to stderr. A tool runs exactly the command of the
 * same name and returns its JSON. Tools that change the machine are marked destructive, so the agent's host asks the
 * person before each call.
 *
 * Calls run side by side: a long one (a verify runs for hours) never holds up a ping or a read-only tool. A call the
 * client cancels is stopped as Ctrl-C would stop it, and gets no answer. A second verify of the same kit is refused
 * by the kit's own lock (kit_busy), and the same call while it still runs here by call_running. A warm or verify of
 * any kit while another runs here is refused by gpuGuard (gpu_busy): every call runs on this process's GPUs.
 */

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Req {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

/** Where a tool says something other than its terminal command does. */
interface McpOverride {
  description?: string;
  annotations?: { readOnlyHint: boolean; destructiveHint: boolean };
  /** Params a tool call must give although the terminal has a default for them. */
  required?: readonly string[];
  /** Param descriptions for the tool, by param name. */
  params?: Readonly<Record<string, string>>;
}

/** serve and rollback start the engine only in a terminal. Over MCP they read the kit and return the line. */
function lineOnly(name: "serve" | "rollback"): McpOverride {
  const what = name === "serve" ? "" : " That line runs the engine as it was before the kit.";
  return {
    description: `Check the kit folder again and return data.line (rightnow kit ${name} <dir> --model <model>) for the person's process manager, plus engine_line and health_url.${what} Runs nothing here.`,
    annotations: { readOnlyHint: true, destructiveHint: false },
  };
}

export const MCP_OVERRIDES: Readonly<Record<string, McpOverride>> = {
  rightnow_kit_serve: lineOnly("serve"),
  rightnow_kit_rollback: lineOnly("rollback"),
  // The folder the host started the server in is no place to put a kit by chance: the call names one.
  rightnow_kit_pull: {
    required: ["dir"],
    params: { dir: "The folder on the GPU machine to put the kit in (absolute, ~ is expanded). The kit goes inside it as kit-<kit id>, and rightnow update puts later kits of the run beside it." },
  },
};

export const INSTRUCTIONS = [
  "RightNow optimization tools. Start with rightnow_doctor. Then call rightnow_whoami. Only if it fails, call rightnow_login: it returns a code and a page. Show both to the person, and call rightnow_login again once they approve.",
  "Make a trace with rightnow_trace_import (from a request log), rightnow_trace_metrics (from the engine's /metrics) or rightnow_trace_record (a pass-through recorder the client is pointed at for a while). Show it with rightnow_trace_show, then send it with rightnow_trace_upload. A trace holds numbers only: never send prompts. rightnow_runs lists runs.",
  "The kit's order: rightnow_kit_pull {id, dir}, rightnow_kit_check, rightnow_kit_warm only when kit_check says warm is true, rightnow_kit_verify, then show the person the numbers. rightnow_kit_pull downloads a paid kit and checks it, and installs nothing. It takes no model. rightnow_kit_check takes model only to match it to the kit. rightnow_kit_warm, rightnow_kit_verify (unless last), rightnow_kit_serve, rightnow_kit_rollback and rightnow_update need model: the absolute folder with the weights.",
  "rightnow_kit_warm and rightnow_kit_verify run the kit's own programs on this machine's GPU: ask the person before each. rightnow_kit_verify starts the engine twice and can run up to the verify_limit_s rightnow_kit_check gives. If the call ends early, read the numbers with rightnow_kit_verify {dir, last:true}. It answers kit_busy while that verify still runs, and verify_not_run if it was stopped. If your host stops long tool calls, run it in a shell instead: rightnow kit verify <dir> --model <model> --json.",
  "rightnow_kit_verify sends nothing unless post is true. Show the person the numbers first. To send numbers already measured: rightnow_kit_verify {dir, last:true, post:true}.",
  "rightnow_kit_serve and rightnow_kit_rollback run nothing here: they return data.line for the person's own process manager. rightnow_update takes the run's newest kit later.",
  "A tool call cannot choose the GPUs (it cannot set CUDA_VISIBLE_DEVICES or HIP_VISIBLE_DEVICES), so one warm or verify runs on them at a time here. On gpu_busy, follow its hint: run the line it gives in a shell, or wait for the step it names to end, or give it to the person.",
  "Follow next in each result.",
].join(" ");

export function toolName(c: Command): string {
  return "rightnow_" + c.words.join("_");
}

/** The params a tool call must give: the command's own required ones, and the tool's (MCP_OVERRIDES). */
function requiredOf(c: Command): string[] {
  const more = MCP_OVERRIDES[toolName(c)]?.required ?? [];
  return c.params.filter((p) => p.required || more.includes(p.name)).map((p) => p.name);
}

/** Does the tool only read, as the MCP host sees it? */
function readsOnly(c: Command): boolean {
  return MCP_OVERRIDES[toolName(c)]?.annotations?.readOnlyHint ?? c.readOnly;
}

export function toolList(): Json[] {
  return COMMANDS.map((c) => {
    const o = MCP_OVERRIDES[toolName(c)] ?? {};
    const readOnly = readsOnly(c);
    return {
      name: toolName(c),
      title: "rightnow " + c.words.join(" "),
      description: o.description ?? c.summary,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: Object.fromEntries(
          c.params.map((p) => [p.name, { type: p.type, description: o.params?.[p.name] ?? p.description, ...(p.enum ? { enum: [...p.enum] } : {}) }]),
        ),
        required: requiredOf(c),
      },
      annotations: { readOnlyHint: readOnly, destructiveHint: o.annotations?.destructiveHint ?? c.changesMachine === true, idempotentHint: readOnly, openWorldHint: false },
    };
  }) as Json[];
}

/** A number param may come as text, as some hosts send it: whole, or with up to three decimals. */
const NUMBER_TEXT = /^[0-9]{1,9}(\.[0-9]{1,3})?$/;

/** Turn a tool's arguments into the command's own argv, so the same checks run. Refusals are usage errors. */
export function argvOf(c: Command, args: Record<string, unknown>): string[] {
  const argv = [...c.words];
  for (const key of Object.keys(args)) {
    if (!c.params.some((p) => p.name === key)) {
      throw usage(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key) ? `"${key}" is not an argument of this tool.` : "An argument is not one this tool takes.");
    }
  }
  for (const name of requiredOf(c)) {
    const v = args[name];
    if (v === undefined || v === null || v === "") throw usage(`${name} is required.`);
  }
  for (const p of c.params) {
    const v = args[p.name];
    if (v === undefined || v === null) continue;
    if (p.type === "boolean") {
      if (typeof v !== "boolean") throw usage(`${p.name} must be true or false.`);
      if (v) argv.push(`--${p.name}`);
      continue;
    }
    let text: string;
    if (p.type === "number") {
      if (typeof v === "number" && Number.isFinite(v)) text = String(v);
      else if (typeof v === "string" && NUMBER_TEXT.test(v)) text = String(Number(v));
      else throw usage(`${p.name} must be a number.`);
    } else {
      if (typeof v !== "string") throw usage(`${p.name} must be a string.`);
      text = v;
    }
    if (p.positional) {
      // A word that starts with a dash would be read as a flag.
      if (text.startsWith("-")) throw usage(`${p.name} cannot start with a dash.`, "Give it as an absolute path or a plain name.");
      argv.splice(c.words.length, 0, text);
    } else argv.push(`--${p.name}=${text}`);
  }
  return argv;
}

/** The hint for a call whose arguments do not fit: every argument the tool takes. */
function takes(c: Command): string {
  const required = requiredOf(c);
  if (c.params.length === 0) return "This tool takes no arguments.";
  return `This tool takes: ${c.params.map((p) => p.name + (required.includes(p.name) ? " (required)" : "")).join(", ")}.`;
}

/** What a tool call gets from its client: a stop (the call was cancelled) and a place for its progress events. */
export interface CallContext {
  signal?: AbortSignal;
  onEvent?: (e: AgentEvent) => void;
}

/** A line for a person, on stderr. A host that stopped reading it never ends a call. */
function toStderr(line: string): void {
  try {
    process.stderr.write(line + "\n");
  } catch {
    // the reader is gone: the line is dropped
  }
}

function toolResult(body: Record<string, unknown>, isError: boolean): Json {
  return { content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: body, isError } as Json;
}

/**
 * Run one tool: the command's JSON as the result, or its error as a tool error (isError), with the command's name, the
 * exit code, error.data and next as --json prints them. Bad arguments are a tool error too, so the model reads them.
 */
export async function callTool(cmd: Command, args: unknown, ctx: CallContext = {}): Promise<Json> {
  const command = cmd.words.join(" ");
  let argv: string[];
  try {
    if (typeof args !== "object" || args === null || Array.isArray(args)) throw usage("The arguments must be an object.");
    argv = argvOf(cmd, args as Record<string, unknown>);
  } catch (e) {
    const err = e instanceof CliError ? e : usage("The arguments do not fit this tool.");
    return toolResult(errorBody(command, new CliError(err.code, err.message, err.exit, err.hint ? `${err.hint} ${takes(cmd)}` : takes(cmd))), true);
  }
  try {
    const parsed = parse(argv.slice(cmd.words.length), new Set(cmd.booleans ?? []));
    parsed.words.unshift(...cmd.words);
    const io: Io = { out: () => {}, err: toStderr, json: true, signal: ctx.signal, onEvent: ctx.onEvent ?? (() => {}) };
    return toolResult(resultBody(await cmd.run(parsed, io)), false);
  } catch (e) {
    return toolResult(errorBody(command, describeUnexpected(e)), true);
  }
}

export async function handle(req: Req, ctx: CallContext = {}, commands: readonly Command[] = COMMANDS): Promise<Json | undefined> {
  const reply = (result: Json): Json => ({ jsonrpc: "2.0", id: req.id ?? null, result });
  const fail = (code: number, message: string): Json => ({ jsonrpc: "2.0", id: req.id ?? null, error: { code, message } });
  if (req.id === undefined) return undefined; // a notification: no answer
  switch (req.method) {
    case "initialize": {
      const asked = typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : "";
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0]!,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "rightnow", title: "RightNow", version: VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: toolList() });
    case "tools/call": {
      const name = req.params?.name;
      const cmd = commands.find((c) => toolName(c) === name);
      if (!cmd) return fail(-32602, "Unknown tool.");
      return reply(await callTool(cmd, req.params?.arguments ?? {}, ctx));
    }
    default:
      return fail(-32601, "Method not found.");
  }
}

/** A progress notification from a command's event: its own fixed words and numbers, never a program's output. */
export interface Progress {
  /** Events of one phase count up together (a download, then a step). */
  phase: string;
  progress: number;
  total: number | null;
  message: string;
}

const STEPS = ["warm", "verify", "serve", "rollback"];

export function progressOf(e: AgentEvent): Progress | null {
  const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const step = typeof e.step === "string" && STEPS.includes(e.step) ? e.step : null;
  const program = step ? `The kit's ${step} program` : "The kit's program";
  const limit = n(e.limit_s);
  const seconds = n(e.seconds);
  switch (e.event) {
    case "started":
      return { phase: `step ${step}`, progress: 0, total: limit, message: `${program} started.` };
    case "running":
      if (seconds === null) return null;
      return { phase: `step ${step}`, progress: seconds, total: limit, message: `${program} is running: ${seconds} s${limit !== null ? ` of at most ${limit} s` : ""}.` };
    case "download": {
      const pct = n(e.percent);
      return pct === null ? null : { phase: "download", progress: pct, total: 100, message: `Downloaded ${pct}%.` };
    }
    case "recording":
      return seconds === null ? null : { phase: "recording", progress: 0, total: seconds, message: `Recording for ${seconds} s.` };
    case "watching":
      return seconds === null ? null : { phase: "watching", progress: 0, total: seconds, message: `Watching the engine's metrics for ${seconds} s.` };
    default:
      return null;
  }
}

/**
 * The progress notifications of one call. Each phase counts on from where the one before ended, so progress only grows
 * (the spec's rule), and total is that phase's end.
 */
export function progressSender(token: string | number, send: (msg: Json) => void): (e: AgentEvent) => void {
  let phase: string | null = null;
  let base = 0;
  let last = -1;
  return (e) => {
    const p = progressOf(e);
    if (!p) return;
    if (p.phase !== phase) {
      phase = p.phase;
      base = last + 1;
    }
    const progress = base + p.progress;
    if (progress <= last) return;
    last = progress;
    send({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress, ...(p.total !== null ? { total: base + p.total } : {}), message: p.message } });
  };
}

/** The same tool with the same arguments, as one key. */
function callKey(name: string, args: unknown): string | null {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return null;
  const a = args as Record<string, unknown>;
  return `${name} ${JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))}`;
}

const toStdout = (line: string): void => {
  process.stdout.write(line);
};
const ignore = (): void => {};

/**
 * The server on `input` and `write` (stdin and stdout). `commands` are the tools it serves: the CLI's own, or in a test
 * the same commands made with a test key.
 */
export async function serve(input: AsyncIterable<Uint8Array> = Bun.stdin.stream(), write: (line: string) => void = toStdout, commands: readonly Command[] = COMMANDS): Promise<number> {
  const decoder = new TextDecoder();
  let buf = "";
  // Once the client stops reading (its host died, or closed our stdout), every later message is dropped. A write never
  // ends the server or a call: a write to a reader that is gone throws (EPIPE), or on some runtimes is an error event.
  let gone = false;
  const lost = (): void => {
    gone = true;
  };
  if (write === toStdout) {
    process.stdout.on("error", lost);
    process.stderr.on("error", ignore);
  }
  const send = (msg: Json) => {
    if (gone) return;
    try {
      write(JSON.stringify(msg) + "\n");
    } catch {
      gone = true;
    }
  };
  /** Calls running now, by request id: each one's stop, and its end. */
  const running = new Map<string | number, { stop: AbortController; done: Promise<void> }>();
  /** Calls that change something, running now, by tool and arguments: a retried call does not run twice at once. */
  const changing = new Set<string>();

  const start = (req: Req & { id: string | number }) => {
    const id = req.id;
    if (running.has(id)) {
      send({ jsonrpc: "2.0", id, error: { code: -32600, message: "A call with this id is still running." } });
      return;
    }
    const name = req.params?.name;
    const cmd = commands.find((c) => toolName(c) === name);
    const args = req.params?.arguments ?? {};
    const key = cmd && !readsOnly(cmd) ? callKey(toolName(cmd), args) : null;
    if (key !== null && changing.has(key)) {
      const busy = new CliError("call_running", "The same call is still running here.", "refused", "It answers when it ends. Call it again after that if you still need to.");
      send({ jsonrpc: "2.0", id, result: toolResult(errorBody(cmd!.words.join(" "), busy), true) });
      return;
    }
    const meta = req.params?._meta as { progressToken?: unknown } | undefined;
    const token = typeof meta?.progressToken === "string" || typeof meta?.progressToken === "number" ? meta.progressToken : null;
    const stop = new AbortController();
    if (key !== null) changing.add(key);
    const end = (msg: Json | undefined) => {
      running.delete(id);
      if (key !== null) changing.delete(key);
      // A cancelled call gets no answer (the spec's rule).
      if (!stop.signal.aborted && msg !== undefined) send(msg);
    };
    const progress = token === null ? null : progressSender(token, send);
    // After a cancel the client forgets the token: a step still stopping sends it nothing more.
    const onEvent = (e: AgentEvent) => {
      if (progress && !stop.signal.aborted) progress(e);
    };
    const done = handle(req, { signal: stop.signal, onEvent }, commands)
      .then(end, () => end({ jsonrpc: "2.0", id, error: { code: -32603, message: "Internal error." } }))
      // Nothing after a call has settled may end the server, which other calls still run in.
      .catch(ignore);
    running.set(id, { stop, done });
  };

  for await (const chunk of input) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line === "") continue;
      if (line.length > 10_000_000) {
        send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Message too large." } });
        continue;
      }
      let req: Req;
      try {
        req = JSON.parse(line);
      } catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } });
        continue;
      }
      if (typeof req !== "object" || req === null || typeof req.method !== "string") {
        if (typeof req === "object" && req !== null && ("result" in req || "error" in req)) continue; // a reply to us: none expected
        send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request." } });
        continue;
      }
      if (req.method === "notifications/cancelled") {
        const target = req.params?.requestId;
        if (typeof target === "string" || typeof target === "number") running.get(target)?.stop.abort();
        continue;
      }
      if (req.method === "tools/call" && (typeof req.id === "string" || typeof req.id === "number")) {
        start(req as Req & { id: string | number });
        continue;
      }
      const res = await handle(req, {}, commands);
      if (res !== undefined) send(res);
    }
  }
  // The client closed its end: calls still running finish (a verify keeps its numbers), then the server exits. That holds
  // when stdout is gone too: their answers are dropped. A client that will not wait sends SIGTERM, which a running step
  // passes to its program.
  await Promise.allSettled([...running.values()].map((r) => r.done));
  if (write === toStdout) {
    process.stdout.off("error", lost);
    process.stderr.off("error", ignore);
  }
  return 0;
}
