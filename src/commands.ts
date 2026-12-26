import { completionScript, SHELLS, SWITCH_ON } from "./completion.ts";
import { RUN_ONLY_PARAMS } from "./core/run-only.ts";
import { PROFILE_COMMANDS, withProfileOption } from "./profiles/profiles.ts";
import { DEPLOY_COMMAND, deployModeHint } from "./kit/deploy.ts";
import { DEFAULT_API, installExample, upgradeGuide } from "./api/client.ts";
import { asked, bool, num, only, req, STATUS_SELECTION_HINT, str, type Parsed } from "./core/args.ts";
import { CliError, usage } from "./core/errors.ts";
import { hfStart } from "./hf-line.ts";
import { CLAUDE_PLAN_PREVIEW, event, fitHint, fmt, helpExample, ownLine, personsScreen, table, terminalWidth, type Io, type McpMode, type Result } from "./core/output.ts";
import { npmChannel, pypiChannel } from "./core/packages.ts";
import { TARGETS } from "./core/platform-targets.ts";
import { VERSION } from "./core/version.ts";
import { GUIDE, GUIDE_STEPS, GUIDE_TOPICS, GUIDE_URL, guideParts, guideStep, LOGIN_DETAILS, MCP_GUIDE, MCP_PAGE, NEVER, PAGE, pathStep, PLAN_PROMPT, SHORT_PROMPT } from "./agent/text.ts";
import { checkGuide, GUIDE_SHA256 } from "./agent/check.ts";
import { DISK_GUIDE, doctor, libraryOf, readLibrary, typeOf } from "./machine/doctor.ts";
import { hfConfig, isModelId, modelOfLink } from "./machine/hf.ts";
import { GPU_TEST_COMMAND } from "./machine/gpu-test.ts";
import { networkHere } from "./core/addresses.ts";
import { calledBy, doctorText, kitDestination, readyFor, readyText } from "./machine/ready.ts";
import { importFile } from "./trace/import.ts";
import { readWindow, synthesizeWindow } from "./trace/metrics.ts";
import { showTraceEndpoint } from "./trace/endpoint.ts";
import { freshOut, pathArg, positional, readTraceFile, regularFile, serializeTrace, traceNext, traceNextText, writeOutFile } from "./core/files.ts";
import { besideLink, linkSays, previewParams, REMOTE_COMMANDS, typedOrder } from "./remote.ts";
import { followsPress, watchPress } from "./watch-press.ts";
import { TARGET_MS_MAX } from "./one-job.ts";
import { RECORD_COMMAND } from "./trace/record.ts";
import { BENCH_COMMAND, BENCH_REQUESTS, BENCH_SECONDS } from "./bench/bench.ts";
import { DETECT_COMMAND } from "./detect/detect.ts";
import { SHAPE_COMMAND } from "./shape/shape.ts";
import { noteBench } from "./brief/asked.ts";
import { briefCommand, SENDING_OPEN } from "./brief/command.ts";
import { modelsCommand, modelsDigestFlag, modelsFlag, namesRecord, recordFlag } from "./models/road.ts";
import { ownCommand, ownCompilerToday, ownPart, ownPythonToday } from "./own/road.ts";
import { ownLend } from "./lend-here.ts";
import { checkHere, endedHere, forPerson, inProcess, keepOnDisk, orderHere } from "./person-order.ts";
import { readServer } from "./brief/server.ts";
import { measureServer } from "./brief/speed.ts";
import { LOGS_COMMAND } from "./logs/logs.ts";
import { CLAUDE_PLAN_HINT, SETUP_AGENT_COMMAND, SETUP_TARGET_HINT } from "./setup/agent.ts";
import { KIT_COMMANDS, VERIFY_CACHE_HELP } from "./kit/run.ts";
import { POD_CLI } from "./kit/kube.ts";
import { kitPackCommand } from "./kit/pack.ts";
import { kitStatusCommand } from "./kit/status.ts";
import { rollbackHint, SKIP_VERIFY_HELP, UPDATE_COMMAND } from "./kit/update.ts";
import { COLUMNS, requireActiveTrace, summarize, traceFields, traceSha256, type Summary, type Trace } from "./trace/trace.ts";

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
  /** MCP discovery only. The CLI still parses numbers, including whole counts, with num().
   * Omit a default if filling it in can change the action or depends on other input. */
  numeric?: { integer?: true; minimum: number; maximum?: number; default?: number };
  /** The first command word after the command's own words, instead of a --flag. */
  positional?: boolean;
  /** Its name in an MCP tool call, when that is not the flag's own name (mcp.ts argName). */
  tool?: string;
  /** false: a terminal flag only, never an MCP tool argument (kit serve --run: a tool call that never returns would hang the agent). */
  mcp?: false;
  /** Only a line that RightNow wrote carries it. The help on a person's own screen leaves it out, and --help --json has it. */
  generated?: true;
  /** Still read, so that no printed line breaks, and offered nowhere: no run takes it today. The help and the shell's completion leave it out, and `--help --json` says what it does. */
  unoffered?: true;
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
   * MCP openWorldHint. Only false marks a tool whose MCP path stays in this process.
   * Reads, optional reports, file shares and external programs can reach other systems.
   * A missing declaration stays open. The hint never changes what a call can do.
   */
  sendsOut?: boolean;
  /**
   * MCP: a tool whose act ends something on RightNow's side for good (a run withdrawn or stopped), so it stays marked
   * destructive. Over MCP it never does it: only the person ends a run, and the tool answers end_needs_person with the run
   * page, nothing sent (remote.ts endByPerson).
   */
  ends?: boolean;
  /** Runs only from the person's own shell, and is never an MCP tool. */
  shellOnly?: boolean;
  /** Hands the words after `--` on to the engine as they are (kit serve, kit rollback). Every other command refuses them (main.ts). */
  engineArgs?: true;
  run(p: Parsed, io: Io): Promise<Result>;
}

const MAX_INPUT = 2 * 1024 * 1024 * 1024;

// Report only the OS and CPU target family. Resolving a Linux libc variant
// would need a host probe. Windows on Arm runs the x64 release under emulation.
// The build embeds neither a source revision nor a timestamp. Never infer
// either from the buyer's project, environment or filesystem.
export function versionData(platform: string = process.platform, arch: string = process.arch) {
  const family = platform === "win32" ? "windows-x64" : platform + "-" + arch;
  const target = (arch === "x64" || arch === "arm64") && Object.hasOwn(TARGETS, family) ? family : null;
  // The contract built into this CLI stays the same under a local API override.
  const api_contract = /\/api\/cli\/(v[0-9]+)$/.exec(DEFAULT_API)?.[1] ?? null;
  return { version: VERSION, target, api_contract, commit: null, build_utc: null };
}

const { line: installLine, shell: installerShell, npm: npmExample } = installExample();
const upgrade = upgradeGuide();
// A path cannot establish the manager, original package name or install location.
// Give context beside the example. Do not echo a local folder or change piped version output.
const upgradeHelp = [
  ...(npmChannel(VERSION) ? ["For npm, keep the original package or alias, manager and location."] : []),
  ...(npmExample ? ["Use the global example only if you installed that exact name globally."] : [
    ...(pypiChannel(VERSION) ? ["If you used pip, pipx or uv, keep using that tool."] : []),
    "For a custom standalone folder, repeat " + (installerShell === "PowerShell" ? "-InstallDir" : "--install-dir") + " with the original installer.",
    "Use the installer example only if its settings match your installation.",
  ]),
  upgrade,
].join("\n");

const METRICS_ROWS = "Arrival times and token lengths are generated separately. Each row is synthetic.";

// Very small or very large partial shares must not read as no hits or all hits.
function cachePercent(share: number): string {
  const percent = share * 100;
  if (percent > 0 && percent < 0.01) return "<0.01%";
  if (percent > 99.9 && percent < 100) return ">99.9%";
  return fmt(percent) + "%";
}

function traceText(t: Trace, where: string | null, s: Summary, io: Io): string {
  const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : 80;
  const percentiles = ["p50", "p90", "p99", "max"] as const;
  const tokens = table(["tokens", ...percentiles], [
    ["input", ...percentiles.map(p => s.input_tokens[p])],
    ["output", ...percentiles.map(p => s.output_tokens[p])],
  ]);
  const transposed = () => table(["tokens", "input", "output"],
    percentiles.map(p => [p, s.input_tokens[p], s.output_tokens[p]]));
  const line = (value: string) => fitHint("  " + value, width);
  const duration = Number.isInteger(s.duration_s) ? fmt(s.duration_s) : String(s.duration_s);
  const rate = s.rate_per_s < 0.1 || s.rate_per_s >= 1e12 ? Number(s.rate_per_s.toPrecision(3)) : fmt(s.rate_per_s);
  const average = s.rate_available ? `${rate} ${s.rate_per_s === 1 ? "request" : "requests"}/s on average` : "average rate unknown";
  const defaults = s.stream_defaulted;
  const on = Math.round(s.stream_share * s.requests);
  const stream = defaults === null ? `Stream on in ${fmt(on)} of ${fmt(s.requests)} saved flags. Defaults unknown.`
    : (defaults === s.requests ? "Streaming unknown." : `Stream on in ${fmt(on - defaults)} of ${fmt(s.requests - defaults)} reported flags.`)
      + (defaults ? ` ${fmt(defaults)} stream ${defaults === 1 ? "flag" : "flags"} defaulted to 1.` : "");
  const lines = [
    where ? `Trace written: ${where}` : "Trace",
    line(`${fmt(s.requests)} ${s.requests === 1 ? "request" : "requests"} over ${duration} s (${average}).`),
    ...(s.duration_s !== s.arrival_span_ms / 1000 ? [line(`Arrivals span ${fmt(s.arrival_span_ms)} ms.`)] : []),
    ...(s.rate_available ? [line("This trace average cannot establish offered load, peak rate or concurrency.")] : []),
    t.source === "metrics" ? line(`Source metrics, arrivals ${t.arrivals}, token counts from ${t.counts === "engine" ? "engine aggregates" : "an estimate"}.`)
      : line(`Source ${t.source}, arrivals ${t.arrivals}, token counts from ${t.counts === "engine" ? "the engine" : "an estimate"}.`),
    ...(t.source === "metrics" && !where ? [line(METRICS_ROWS)] : []),
    "",
    tokens.split("\n").some(row => row.length > width) ? transposed() : tokens,
    "",
    line(stream),
    line(s.input_tokens.max === 0 ? "No input tokens in the trace. Cache share unknown."
      : `Stored cache share ${cachePercent(s.cached_share)}.` + (s.cache_defaulted === null
        ? " A zero count may mean unknown." : s.cache_defaulted
          ? ` Cache use unknown for ${fmt(s.cache_defaulted)} of ${fmt(s.requests)} rows. Those rows store zero.` : "")),
    line(`Stored session IDs ${fmt(s.sessions)}. Stored prefix groups ${fmt(s.prefix_groups)}.`),
  ];
  return lines.join("\n");
}

// Show the same eight values in every layout. Keep each value with its field name on a narrow terminal.
function traceRows(rows: Trace["rows"], width: number): string {
  // Most terminals cannot fit even the column headings. Avoid building a wide grid for them.
  if (COLUMNS.join("  ").length <= width) {
    const grid = table([...COLUMNS], rows);
    const first = grid.indexOf("\n");
    if ((first < 0 ? grid.length : first) <= width) return grid;
  }
  if (!rows.length) return wrap(COLUMNS.join(" "), width).join("\n");
  return keyRows(rows.map((row, i) => [
    `#${i + 1}`, COLUMNS.map((name, j) => `${name}=${fmt(row[j]!)}`).join(" "),
  ] as const), width).join("\n");
}

function metricsText(m: ReturnType<typeof synthesizeWindow>["metrics"], io: Io): string {
  const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : 80;
  const method = (s: string) => s === "histogram" ? "a sample from the histogram"
    : s === "mean" ? "the rounded window average" : "the rounded window average (buckets did not match)";
  return [
    "",
    "  " + METRICS_ROWS,
    m.requests_from === "finished" ? "  Rows follow the completed request count." : "  Rows follow matching input and output counts.",
    `  Input lengths use ${method(m.input_lengths)}.`,
    `  Output lengths use ${method(m.output_lengths)}.`,
    m.cache_hit_share === null ? "  Cache hits are unknown."
      : `  Cache hits were ${cachePercent(m.cache_hit_share)} of queries. Cached tokens are rounded per row.`,
  ].map(s => fitHint(s, width)).join("\n");
}

const MODEL_CHECK_STEPS = "Model check in steps 2 and 4. Measuring is optional and needs separate permission.";

/** The command for a computer that a person lends, where this release has it. */
const OWN = ownCommand();
const MODELS = modelsCommand();
/** The guide's part for a run on a person's own computer. Its flag is there exactly when the part is. */
const OWN_PART = ownPart();
/** A model is named, so the questions at a person's own terminal are about that one. The record of a real call brings its own answers. */
const named = (p: Parsed): boolean => !namesRecord(p.flags);
export const COMMANDS: Command[] = [
  {
    words: ["version"],
    sendsOut: false,
    summary: "Print the CLI's version.",
    params: [],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      // Only a person in a terminal needs instructions for identifying the selected command.
      const width = terminalWidth(io.tty?.outColumns);
      const guide = !io.json && io.tty?.out
        ? [...copyCheck(width), "", ...upgradeHelp.split("\n").flatMap(line => line === installLine ? [line] : wrap(line, width))].join("\n")
        : upgrade;
      return { command: "version", data: versionData(), text: `rightnow ${VERSION}\n${guide}` };
    },
  },
  {
    words: ["doctor"],
    summary: "Read this machine: GPU, driver, which GPUs are in use (free_gpus), each GPU where there are several (gpu_list), engine, systemd, disk, user. On Linux, check that python3 runs for kit warm and verify. Sends nothing (--network tries addresses, with nothing of this machine). data.checks read pass, warn or fail in result: fail stops a kit on this machine, warn is worth a look. Three more checks come only when they have something to say: agent_skill, the RightNow skill in Claude Code's folder (a warning if the CLI version or generated instructions differ), tools_entry, the coding agents on Windows whose settings start our tools in an old way that can keep a window open, and bun_env, the variables Bun reads before rightnow starts (named, never their value). With --for ORG/NAME, it also says whether this machine is ready for that model: data.for.verdict is ready or fix_first, and data.for.fix_first names the one thing to fix first. The no_python result means Python 3 could not be confirmed. The no_runtime result means that the model may need no serving engine: ask the person whether vllm or sglang serves it or their own Python calls it, and install nothing before.",
    params: [
      {
        name: "for",
        type: "string",
        description: "A Hugging Face model ID (org/name). Checks config.json and safetensors files in the local cache, space on the cache and home disks, GPU availability and the engine. Looks in HF_HUB_CACHE, HF_HOME/hub, XDG_CACHE_HOME/huggingface/hub and ~/.cache/huggingface/hub. " + DISK_GUIDE + " Nothing goes over the network.",
      },
      { name: "kit-dir", type: "string", description: "With --for, read free space on the kit drive. Ask first. Use an existing absolute local folder." },
      { name: "network", type: "boolean", description: "Alone: list the addresses that RightNow needs and this network blocks." },
    ],
    readOnly: true,
    async run(p, io) {
      only(p, ["for", "kit-dir", "network"]);
      if (bool(p, "network")) {
        if (p.flags.has("for") || p.flags.has("kit-dir")) throw usage("--network is a look of its own.", "Leave --for and --kit-dir out.");
        const r = await networkHere({ signal: io.signal });
        return { command: "doctor", data: r.data, text: r.text, ...(!r.open && { exit: "network" as const, exitMeans: "This network blocks an address that RightNow needs. data.blocked names it. This command did not fail." }) };
      }
      const named = str(p, "for"), model = named === undefined ? undefined : modelOfLink(named)?.model ?? named;
      // The id names a folder in the cache, so it is checked strictly first, and never echoed when it is refused.
      if (model !== undefined && !isModelId(model)) {
        const line = "rightnow doctor --for ORG/NAME";
        const hint = "Replace ORG/NAME with the model ID from its page.\n";
        throw Object.assign(usage("--for takes a Hugging Face model id like org/name.", hint + line + " --json"), {
          person: hint + helpExample(line, process.stderr.isTTY === true),
        });
      }
      const dir = str(p, "kit-dir");
      if (dir !== undefined && !model) throw usage("Use --kit-dir with --for ORG/NAME.");
      const kitDir = dir === undefined ? undefined : kitDestination(dir);
      // Only a computer that can lend its GPU is asked for its framework: that reads some files whole.
      const machine = await doctor(), lends = machine.gpu && !machine.own_run ? { maker: machine.gpu.vendor ?? null, target: typeOf(machine.gpu) } : null;
      const [compiler, own_python] = lends ? await Promise.all([ownCompilerToday(process.env, lends.maker), ownPythonToday(process.env, io.json ? undefined : line => io.err(line), lends)]) : [null, null];
      const r = { ...machine, ...(compiler && { own_run: { open: false as const, ...compiler } }), ...(own_python && { own_python }) };
      const head = doctorText(r);
      if (model === undefined) return { command: "doctor", data: r, text: head };
      // Only where this machine has no engine and the model may need none: what the person's own Python calls it with.
      const config = r.engine ? null : hfConfig(model, process.env), name = calledBy(config) === "engine" ? null : libraryOf(config), version = name && await readLibrary(name);
      const deps = { kitDir, library: name && version ? { name, version } : null }, first = readyFor(model, r, deps);
      // Only where the weights are what is missing: how this computer can get them.
      const ready = first.download_line === undefined ? first : readyFor(model, r, { ...deps, hf: await hfStart(process.env) });
      return { command: "doctor", data: { ...r, for: ready }, text: `${head}\n\n${readyText(ready)}` };
    },
  },
  GPU_TEST_COMMAND,
  // A later brief has to know what the server had counted before this asked it anything.
  { ...BENCH_COMMAND, run: (p, io) => BENCH_COMMAND.run(p, io, noteBench) },
  DETECT_COMMAND,
  briefCommand({ read: readServer, speed: measureServer }),
  SHAPE_COMMAND,
  ...(MODELS ? [MODELS.MODELS_COMMAND] : []),
  {
    words: ["guide"],
    summary: "The whole way on one page, offline. Read --step N only for what is not on it. Add --all for its whole text, --part 1 if cut off. --plan is a planning prompt. Only --check reads the website.",
    params: [
      {
        name: "check",
        type: "boolean",
        description: "Compare the guide on RightNow's site with this release's (data.release_sha256, in the signed SHA256SUMS). Ends with error.code guide_differs when they differ. Reads one page, sends nothing about this machine.",
      },
      {
        name: "step",
        type: "number",
        numeric: { integer: true, minimum: 1, maximum: GUIDE_STEPS },
        description: `${GUIDE_TOPICS.map(([n, title]) => `${n}. ${title}`).join("\n")}\n${MODEL_CHECK_STEPS}\nRead one step, 1 to ${GUIDE_STEPS}: its normal path. The last includes the report. data.step is its number. Whole steps return data.guide and a null data.prompt. Parts return data.fragment.`,
      },
      {
        name: "all",
        type: "boolean",
        description: "With --step, the whole step with the rules, for anything the short one does not name. Without --step, the one page.",
      },
      {
        name: "part",
        type: "number",
        numeric: { integer: true, minimum: 1 }, // The selected step determines its last part.
        description: "With --mcp, the part to read. With --step, read 1 (the rules) through data.parts in order. Match data.step and data.part to each call. Stop on missing or cut-off output, a mismatch, or any change in data.parts or data.guide_sha256. Join data.fragment unchanged. Never act on a partial step.",
      },
      {
        name: "mcp",
        type: "boolean",
        description: "How the MCP tools work together: the list of its parts. With --part N, that part alone.",
      },
      ...(OWN_PART === null ? [] : [{ name: "own", type: "boolean" as const, description: "A run on your own computer: the whole way, from the first look to the kit. Use alone." }]),
      {
        name: "plan",
        type: "boolean",
        description: "Return a short planning prompt in data.prompt. No project reads or service calls. Use alone. The prompt grants no permission to act.",
      },
    ],
    booleans: ["check", "plan", "all", "mcp", ...(OWN_PART === null ? [] : ["own"])],
    readOnly: true,
    async run(p, io) {
      only(p, ["check", "step", "part", "plan", "all", "mcp", ...(OWN_PART === null ? [] : ["own"])]);
      if (OWN_PART !== null && bool(p, "own")) {
        if (["check", "step", "part", "plan", "all", "mcp"].some(f => p.flags.has(f))) throw usage("Use --own alone.");
        return { command: "guide", data: { scope: "own", guide: OWN_PART, prompt: null }, text: OWN_PART.trimEnd() };
      }
      if (bool(p, "mcp")) {
        if (["check", "step", "plan", "all"].some(f => p.flags.has(f))) throw usage("Use --mcp alone or with --part.");
        const { INSTRUCTIONS, MCP_PARTS } = await import("./mcp.ts");
        const parts = MCP_PARTS.length, part = num(p, "part", 1, parts);
        if (part !== undefined && !Number.isInteger(part)) throw usage("--part takes a whole part number.");
        const title = (n: number) => `${n}. ${MCP_PARTS[n - 1]!.title}`;
        if (part !== undefined) {
          const guide = `## ${title(part)}\n\n${MCP_PARTS[part - 1]!.text}\n`;
          return { command: "guide", data: { scope: "mcp", guide, prompt: null, part, parts }, text: guide.trimEnd() };
        }
        const guide = `How the tools work together, in ${parts} parts. Read the one that covers your next step, to its end, before you take that step: \`rightnow guide --mcp --part N\`.\n\n${MCP_PARTS.map((_, i) => title(i + 1)).join("\n")}\n`;
        return { command: "guide", data: { scope: "mcp", guide, prompt: null, parts }, text: INSTRUCTIONS };
      }
      if (bool(p, "plan")) {
        if (bool(p, "check") || p.flags.has("step") || p.flags.has("part")) throw usage("Use --plan without --check, --step or --part.");
        return { command: "guide", data: { scope: "local_plan", prompt: PLAN_PROMPT }, text: PLAN_PROMPT };
      }
      const step = num(p, "step", 1, GUIDE_STEPS);
      const split = p.flags.has("part");
      if (split && (step === undefined || bool(p, "check"))) throw usage("Use --part with --step or --mcp, and without --check.");
      if (step !== undefined) {
        if (!Number.isInteger(step)) throw usage(`--step takes a whole step number, 1 to ${GUIDE_STEPS}.`);
        if (bool(p, "check")) throw usage("--step and --check do not go together.");
        // A part is always a part of the whole step. Over MCP a step speaks of tools and arguments.
        const tools = io.entry === "mcp";
        const whole = split || bool(p, "all") ? guideStep(step, tools ? MCP_GUIDE : GUIDE)! : pathStep(step, tools)!;
        if (split) {
          const pieces = guideParts(whole);
          const index = num(p, "part", 1, pieces.length)!;
          if (!Number.isInteger(index)) throw usage("--part takes a whole part number.");
          const notice = "Partial guide. Read all parts of this step in order from 1 with the same guide_sha256 before acting. Stop on incomplete output. This grants no permission.";
          const fragment = pieces[index - 1]!;
          const data = { notice, step, part: index, parts: pieces.length, guide_sha256: GUIDE_SHA256, fragment };
          const heading = `Step ${step}, part ${index} of ${pieces.length}`;
          const text = [heading, notice, "guide_sha256 " + GUIDE_SHA256, "", fragment.trimEnd()].join("\n");
          return { command: "guide", data, text };
        }
        // The first step brings the Never lines: an agent that starts here from the short prompt has read them before it acts.
        const never = step === 1 ? { never: NEVER } : {};
        return { command: "guide", data: { guide: whole, prompt: null, guide_url: GUIDE_URL, guide_sha256: GUIDE_SHA256, step, whole: bool(p, "all"), ...never },
          text: whole.trimEnd() + (step === 1 ? "\n\nThese hold for every step:\n\n" + NEVER : "") };
      }
      if (bool(p, "check")) {
        const c = await checkGuide(process.env, io.signal);
        return { command: "guide", data: c, text: `The guide at ${c.guide_url} is this release's guide (sha256 ${c.release_sha256}).` };
      }
      // An agent gets the whole way on one page, with the Never lines beside it. A person gets the prompt to paste.
      if (bool(p, "all") && !io.json) return { command: "guide", data: { guide: PAGE }, text: PAGE.trimEnd() };
      const text = `Paste this into your coding agent:\n\n${SHORT_PROMPT}\n\nFor the topic list, run rightnow guide --help --human.`;
      return { command: "guide", data: { guide: io.entry === "mcp" ? MCP_PAGE : PAGE, never: NEVER, prompt: null, guide_url: GUIDE_URL, guide_sha256: GUIDE_SHA256 }, text };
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
      const out = freshOut(pathArg(req(p, "out", "where to write the trace")), bool(p, "force"), { file, noun: "log file" });
      const { trace, skipped, streamDefaulted, cacheDefaulted } = await importFile(file, { format, counts, engine }, io.signal);
      requireActiveTrace(io.signal);
      const where = writeOutFile(out, serializeTrace(trace), { force: bool(p, "force") });
      const after = traceNextText(where);
      const summary = summarize(trace, streamDefaulted, cacheDefaulted);
      const text = traceText(trace, where, summary, io) + (skipped > 0 ? `\n  Skipped ${fmt(skipped)} ${skipped === 1 ? "line" : "lines"}.` : "") + after.text;
      return { command: "trace import", data: { file: where, skipped, fields: traceFields(trace), summary, sha256: traceSha256(trace) }, text, next: after.next };
    },
  },
  {
    words: ["trace", "metrics"],
    summary: "Read the vLLM /metrics page twice to generate a synthetic trace. See data.metrics for the count and sampling methods.",
    params: [
      { name: "url", type: "string", required: true, description: "The engine's metrics page, for example http://127.0.0.1:8000/metrics." },
      { name: "seconds", type: "number", numeric: { minimum: 30, maximum: 86_400, default: 600 }, description: "How long to watch, 30 to 86400 (default 600)." },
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
        event(io, { event: "watching", ...(showTraceEndpoint(url, "url") && { url }), seconds: s });
        if (!io.json) io.err(fitHint(`Watching the engine's metrics for ${s} s. The trace stays on this machine.`, terminalWidth(io.tty?.err ? io.tty.errColumns : undefined)));
      }, io.signal);
      requireActiveTrace(io.signal);
      const { trace, metrics } = synthesizeWindow(w);
      // A watch that took its whole window is never lost to a file made at --out meanwhile: it is kept beside it.
      requireActiveTrace(io.signal);
      const where = writeOutFile(full, serializeTrace(trace), { force: bool(p, "force"), keep: { noun: "trace", next: traceNext } });
      const after = traceNextText(where);
      const summary = summarize(trace, trace.rows.length, metrics.cache_hit_share === null ? trace.rows.length : 0);
      return { command: "trace metrics", data: { file: where, fields: traceFields(trace), summary, metrics, sha256: traceSha256(trace) }, text: traceText(trace, where, summary, io) + metricsText(metrics, io) + after.text, next: after.next };
    },
  },
  RECORD_COMMAND,
  {
    words: ["trace", "check"],
    summary: "Check a trace file against rightnow-trace.v1. data.sha256 names this exact trace. The average uses saved rows and the file duration. Stream flags can include defaults.",
    params: [{ name: "file", type: "string", positional: true, required: true, description: "The trace file." }],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      const t = readTraceFile(positional(p, 2, "trace file"));
      const sha256 = traceSha256(t);
      const summary = summarize(t);
      return { command: "trace check", data: { valid: true, fields: traceFields(t), summary, sha256 }, text: "The trace meets the contract.\n" + traceText(t, null, summary, io) + "\nTrace SHA256\n" + sha256 };
    },
  },
  {
    words: ["trace", "show"],
    summary: "Preview the fields and the first rows of a trace. Nothing is sent. data.sha256 matches trace check for the same trace.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The trace file." },
      { name: "rows", type: "number", numeric: { minimum: 0, maximum: 10_000, default: 10 }, description: "How many rows to preview (default 10)." },
    ],
    readOnly: true,
    async run(p, io) {
      only(p, ["rows"]);
      const t = readTraceFile(positional(p, 2, "trace file"));
      const n = num(p, "rows", 0, 10_000) ?? 10;
      const fields = traceFields(t);
      const rows = t.rows.slice(0, n);
      const sha256 = traceSha256(t);
      const columns = io.tty?.out ? io.tty.outColumns : undefined;
      const width = columns && Number.isInteger(columns) && columns > 2 ? columns : 80;
      const total = t.rows.length;
      const shown = rows.length > 0 && rows.length < total ? "the first " : "";
      const meta = table(["field", "value"], Object.entries(fields).map(([k, v]) => [k, String(v)]));
      const text = [
        ...wrap("Trace preview. Nothing was sent.", width),
        ...wrap(`Showing ${shown}${fmt(rows.length)} of ${fmt(total)} ${total === 1 ? "row" : "rows"}.`, width),
        ...wrap("No prompts or model outputs.", width),
        ...(t.source === "metrics" ? wrap(METRICS_ROWS, width) : []),
        "Trace SHA256", sha256,
        "",
        ...meta.split("\n").flatMap(line => wrap(line, width)),
        "",
        traceRows(rows, io.json ? Infinity : width),
      ].join("\n");
      return { command: "trace show", data: { fields, columns: COLUMNS, rows, total_rows: total, sha256 }, text };
    },
  },
  ...REMOTE_COMMANDS.map(withProfileOption).map(c => c.words.join(" ") === "optimize"
    ? { ...c, run: (p: Parsed, io: Io) => named(p) && forPerson(p, io, {}) ? orderHere(p, io, { run: inProcess(find), keep: keepOnDisk(), typed: q => { typedOrder(q); const says = linkSays(q); if (says) io.err(says); }, ...(OWN && { lend: ownLend(OWN) }) })
      : followsPress(p) ? watchPress(p, io, { start: c.run, run: inProcess(find) }) : c.run(p, io) }
    : c.words.join(" ") === "check" ? { ...c, run: async (p: Parsed, io: Io) => { return named(p) && forPerson(p, io, {}) ? besideLink(await checkHere(p, io, { run: inProcess(find), check: c.run }), p) : c.run(p, io); } }
    : c.words.join(" ") === "run" ? { ...c, run: async (p: Parsed, io: Io) => { const r = await c.run(p, io); return forPerson(p, io, {}) ? endedHere(r) : r; } } : c),
  withProfileOption(LOGS_COMMAND),
  ...PROFILE_COMMANDS,
  kitStatusCommand(),
  ...KIT_COMMANDS,
  kitPackCommand(),
  DEPLOY_COMMAND,
  UPDATE_COMMAND,
  ...(OWN ? [OWN.connectCommand] : []),
  SETUP_AGENT_COMMAND,
  {
    words: ["completion"],
    sendsOut: false,
    summary: "Print a shell completion script.",
    params: [{ name: "shell", type: "string", required: true, positional: true, enum: SHELLS, description: "The shell that will read the script." }],
    shellOnly: true,
    readOnly: true,
    async run(p) {
      only(p, []);
      const shell = positional(p, 1, "shell");
      const script = completionScript(shell, [...COMMANDS, MCP_HELP]);
      return { command: "completion", data: { shell, script }, text: script };
    },
  },
];

export function find(words: readonly string[]): { cmd: Command; used: number } | null {
  let best: { cmd: Command; used: number } | null = null;
  for (const cmd of COMMANDS) {
    if (cmd.words.every((w, i) => words[i] === w) && (!best || cmd.words.length > best.used)) best = { cmd, used: cmd.words.length };
  }
  return best;
}

/** Keep both selectors before the model, even when a small screen wraps the example. */
const CHECK_EXAMPLE = "rightnow check --workspace-id ID ORG/NAME --gpu KIND --count N";
/** What a person types first. Their own terminal shows the workspace and asks. Any other shell gets the full line to run. */
const FIRST_CHECK = "rightnow check ORG/NAME --gpu KIND --count N";
const LOCAL_CHECK = "rightnow check --dry-run ORG/NAME --gpu KIND --count N";

/** Use single-word placeholders so copying an example never redirects shell input or output. */
const EXAMPLES: Readonly<Record<string, string>> = {
  completion: "rightnow completion bash --human",
  version: "rightnow version --json",
  doctor: "rightnow doctor --json",
  "gpu-test": "rightnow gpu-test --dry-run --json",
  bench: "rightnow bench --url http://127.0.0.1:8000 --model SERVED_MODEL",
  detect: "rightnow detect --url http://127.0.0.1:8000 --json",
  brief: "rightnow brief --url http://127.0.0.1:8000 --dry-run --json",
  shape: "rightnow shape --json",
  ...(MODELS ? { models: MODELS.MODELS_EXAMPLE } : {}),
  guide: "rightnow guide --step 1 --json",
  "trace import": "rightnow trace import requests.jsonl --out trace.json",
  "trace metrics": "rightnow trace metrics --url http://127.0.0.1:8000/metrics --seconds 600 --out trace.json",
  "trace record": "rightnow trace record --upstream http://127.0.0.1:8000 --listen 127.0.0.1:8001 --seconds 3600 --out trace.json",
  "trace check": "rightnow trace check trace.json",
  "trace show": "rightnow trace show trace.json --rows 20",
  login: "rightnow login",
  logout: "rightnow logout",
  whoami: "rightnow whoami --json",
  "profile save": "rightnow profile save demo --workspace SLUG --workspace-id ID --environment test",
  "profile list": "rightnow profile list",
  "profile show": "rightnow profile show demo",
  catalog: "rightnow catalog --json",
  check: CHECK_EXAMPLE + " --json",
  // Only a check can supply the digest for a later submission.
  optimize: CHECK_EXAMPLE + " --json",
  withdraw: "rightnow withdraw RUN_ID",
  stop: "rightnow stop RUN_ID",
  runs: "rightnow runs --workspace-id ID --json",
  run: "rightnow run --workspace-id ID RUN_ID --wait --until done --json",
  logs: "rightnow logs --workspace-id ID RUN_ID --follow --json",
  "kit pull": "rightnow kit pull --dir KIT_HOME RUN_ID --json",
  "kit pack": "rightnow kit pack KIT_DIR",
  "kit status": "rightnow kit status KIT_HOME --json",
  "kit check": "rightnow kit check KIT_DIR --json",
  "kit warm": "rightnow kit warm --model MODEL_DIR KIT_DIR --json",
  "kit serve": "rightnow kit serve --json --model MODEL_DIR KIT_DIR",
  deploy: "rightnow deploy RUN_ID --json",
  "kit verify": "rightnow kit verify --last --model MODEL_DIR KIT_DIR --json",
  "kit rollback": "rightnow kit rollback --json --model MODEL_DIR KIT_DIR",
  "kit manifest": "rightnow kit manifest --image IMAGE_REF KIT_DIR",
  update: "rightnow update --check --model MODEL_DIR KIT_DIR",
  "setup agent": "rightnow setup agent --target codex",
};

export function exampleOf(cmd: Command): string | null {
  return EXAMPLES[cmd.words.join(" ")] ?? (cmd === OWN?.connectCommand ? OWN.CONNECT_HELP.example : null);
}

// Only use fixed templates, never a value from the caller. A returned command
// can carry checks that no generic example can safely reconstruct.
type Selection = { example: string | null; note: string; params?: Command["params"]; usage?: string; shell?: typeof SHELLS[number]; humanOnly?: boolean };

// A person needs the script, even in an agent shell. Machine examples add --json separately.
const personExample = (line: string, selection?: Selection) => selection?.shell ? line + " --human" : line;

export function selectedHelp(cmd: Command, head: readonly string[], parsed?: Parsed): Selection | undefined {
  // A duplicate flag can interrupt parsing. Keep the same safeguards on the usage error.
  const has = (name: string) => parsed ? parsed.flags.has(name)
    : head.some(a => a === "--" + name || a.startsWith("--" + name + "="));
  const original = (note: string): Selection => ({ example: null, note });
  switch (cmd.words.join(" ")) {
    case "completion": {
      if (parsed?.words.length === 1) break;
      const shell = parsed?.words.length === 2 && SHELLS.find(s => s === parsed.words[1]);
      if (!shell) return original("Choose bash, zsh, fish or powershell.");
      const example = "rightnow completion " + shell;
      return { shell, example, usage: "Usage: " + example + " [OPTIONS]",
        note: cmd.summary + " No files or settings change. Use --human for the script or read data.script with --json. Review it before loading it." };
    }
    case "check":
      if (has("dry-run")) return { example: LOCAL_CHECK, params: previewParams(cmd.params, "cli"),
        usage: "Usage: rightnow check --dry-run [OPTIONS] ORG/NAME --gpu KIND --count N",
        note: "Each local preview starts fresh. The CLI saves no draft and sends nothing. " +
          "To change one setting, keep --dry-run and edit your full original command. " +
          "The body can include defaults and omits workspace options. Workspace, fit and cost stay unchecked." };
      break;
    case "guide":
      if (asked(head, "plan")) return { example: "rightnow guide --plan", params: cmd.params.filter(p => p.name === "plan"),
        usage: "Usage: rightnow guide --plan",
        note: "Print a planning prompt. This reads no project files and contacts no service." };
      break;
    case "run": {
      if (has("resume") || has("save-resume") || has("agent-config")) {
        const resume = has("resume") || has("agent-config");
        const names = resume ? ["resume", "agent-config"] :
          ["id", "save-resume", "workspace", "workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings"];
        return {
          example: null, humanOnly: true,
          usage: resume ? "Usage: rightnow run --resume NAME [--agent-config]"
            : "Usage: rightnow run RUN_ID --workspace SLUG --workspace-id ID --save-resume NAME",
          note: resume ? "RightNow checks the workspace and original settings again. This only reads the run."
            : "Choose a local name with up to 32 lowercase letters, digits or dashes. Existing names stay unchanged.",
          params: cmd.params.filter(p => names.includes(p.name)),
        };
      }
      // A duplicated selector can prevent parsing. An explicit false or 0
      // must not turn an ordinary checked read into a status-only read.
      const statusOnly = asked(head, "status-only");
      if (["run-page-sha256", "run-model-sha256", "run-settings", "revision"].some(has)) {
        if (!statusOnly && has("workspace-id")) {
          return original("Keep the original rightnow run --workspace-id value, workspace slug, run ID and all returned checks.");
        }
        return original("Keep the original run ID, workspace and all checks in the returned command." +
          (statusOnly ? " Keep --status-only for one read." : ""));
      }
      if (statusOnly) return { example: "rightnow run --workspace-id ID RUN_ID --status-only",
        note: "Read the state once without links or actions. Keep the original workspace and run ID." };
      break;
    }
    case "kit pull":
    case "deploy": {
      const note = cmd.words[0] === "deploy" && deployModeHint(has);
      if (note) return original(note);
      if (has("expect-kit")) return original("Keep --expect-kit, the original run ID, workspace checks, folders and reporting choice. Do not retry with a different kit.");
      if (has("workspace") || has("workspace-id")) {
        return original("Keep the original run ID, workspace checks and folder. Stop if the workspace differs.");
      }
      break;
    }
    case "update":
      if (has("back") || has("expect-previous")) return original(rollbackHint(has("no-send")));
      if (has("no-send")) return { example: "rightnow update --check --no-send --model MODEL_DIR KIT_DIR",
        note: "Check with RightNow for a newer kit. Keep new reports here. Both kit folders stay unchanged." };
      break;
    case "setup agent": {
      const target = parsed?.flags.get("target");
      const skillOptions = has("remove") || has("force") || has("workspace") || has("project");
      const planning = has("plan-only");
      if (target === "claude" && planning) {
        // Installation (even --dry-run) can check the account. Keep this correction offline.
        return {
          usage: "Claude Code planning",
          example: null,
          note: CLAUDE_PLAN_HINT,
          params: cmd.params.filter(p => p.name === "target").map(p => ({
            ...p, enum: ["claude"], required: true, description: "Claude Code setup does not accept --plan-only.",
          })),
        };
      }
      if (target === "codex" || planning) {
        // Even invalid combinations must keep the help local and never suggest a skill install.
        const enabled = (name: string) => {
          const value = parsed?.flags.get(name);
          return value === true || value === "true" || value === "1";
        };
        const valid = target === "codex" && !skillOptions && (!planning || enabled("plan-only")) &&
          (!has("dry-run") || enabled("dry-run"));
        return {
          usage: "Usage: rightnow setup --target codex [--plan-only] [--dry-run]",
          example: valid ? planning ? "rightnow setup agent --target codex --plan-only" : "rightnow setup --target codex --dry-run" : null,
          note: !valid ? "Keep --target codex. Only --dry-run and --plan-only apply to this preview." :
            (planning ? "Preview local planning with the two listed tools." : "Preview a local Codex MCP entry for rightnow_version.") +
            " This can show the CLI path. No sign-in or settings change.",
          params: cmd.params.filter(p => ["target", "dry-run", "plan-only"].includes(p.name)).map(p => p.name === "target"
            ? { ...p, enum: ["codex"], required: true, description: "Keep codex to preview the local MCP entry." }
            : p.name === "dry-run" ? { ...p, description: "Preview only. No settings change." } : p),
        };
      }
      if (parsed && has("target") && target !== "claude") return original(SETUP_TARGET_HINT);
      // Every agent on this computer: the command's own help says it whole.
      if (!has("target") && !has("workspace") && !has("project") && !has("force")) break;
      if (skillOptions || (!parsed && has("target"))) {
        const which = target === "claude" ? "--target claude" : "the original target";
        return original(`Check the workspace and folder. Keep ${which}. Use --dry-run to preview an installation.`);
      }
      if (target === "claude") {
        return { example: "rightnow setup --target claude --dry-run", note: "Preview Claude Code setup. This checks your sign-in with RightNow. No settings change.",
          params: cmd.params.filter(p => p.name !== "plan-only") };
      }
      break;
    }
  }
}

/**
 * A usage error with no hint of its own (a missing or extra argument) names this command's own line, never the generic
 * "rightnow <command> --help": `Like this: rightnow run --workspace-id ID RUN_ID --wait --until done --json. All its flags: rightnow run --help.`
 */
export function withUsage(e: CliError, cmd: Command, selection?: Selection, typed?: Parsed): CliError {
  if (e.code !== "usage") return e;
  // A person reads the line of the very command they typed, with the model or the run they gave already in it.
  const page = personsScreen() ? PERSON_HELP[cmd.words.join(" ")]?.own : undefined;
  if (page && !e.hint && (e as CliError & { person?: string }).person === undefined) {
    const given = typed?.words[cmd.words.length];
    return Object.assign(e, { person: ["Like this:", ownLine(...page.example(given && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(given) ? given : undefined)),
      "All its options:", ownLine(...cmd.words, "--help")].join("\n") });
  }
  if (selection && (!e.hint || e.hint.startsWith("Flags of this command: "))) {
    if (!selection.example) return usage(e.message, selection.note);
    if (cmd.words[0] === "run") return usage(e.message, STATUS_SELECTION_HINT);
    const line = selection.example;
    return Object.assign(usage(e.message, line + " --json"), { person: helpExample(personExample(line, selection), process.stderr.isTTY === true) });
  }
  // A misspelled flag should keep its list of choices and offer the same short local read.
  if (cmd.words[0] === "guide" && (!e.hint || e.hint.startsWith("Flags of this command: "))) {
    const hint = (json: boolean) => {
      const line = (example: string) => json ? example + " --json" : helpExample(example, process.stderr.isTTY === true);
      return [
        ...(e.hint ? [json ? e.hint : "Flags: " + cmd.params.map(p => "--" + p.name).join(", ")] : []),
        "Find the step number offline", line("rightnow guide --help"),
        "Replace N with that number", line("rightnow guide --step N --part 1"),
        "Read every part in order with the same guide_sha256 before acting.",
      ].join("\n");
    };
    return Object.assign(usage(e.message, hint(true)), { person: hint(false) });
  }
  if (e.hint) return e;
  const words = `rightnow ${cmd.words.join(" ")}`;
  // A command that ends a run (stop, withdraw) shows no line to run: only the person ends a run.
  // Whoever types a check without its parts has no workspace ID to fill in yet. The preview needs none, and comes first.
  const example = cmd.ends === true ? null : cmd.words[0] === "check" ? FIRST_CHECK + " --dry-run --json" : exampleOf(cmd);
  const hint = `${example ? `Like this: ${example}. ` : ""}All its flags: ${words} --help.`;
  return new CliError(e.code, e.message, e.exit, hint, { next: e.next, data: e.data, human: e.human });
}

/** The commands under a first word that is not a command itself (`kit`, `trace`). */
export function groupOf(word: string): Command[] {
  return COMMANDS.filter((c) => c.words.length > 1 && c.words[0] === word);
}

/** One command for `--help --json`: its words, summary, params and example. */
export function helpEntry(c: Command, selection?: Selection) {
  return {
    words: [...c.words],
    summary: selection?.note ?? c.summary,
    params: (selection?.params ?? c.params).map((p) => ({ name: p.name, type: p.type, required: p.required === true, positional: p.positional === true, enum: p.enum ? [...p.enum] : null, description: p.description })),
    example: selection ? selection.example && selection.example + " --json" : exampleOf(c),
  };
}

/** The same command in the list of all of them: what it does, the names it takes, an example. Its own help holds the rest, and with it the flags that are offered nowhere. */
export const briefEntry = (c: Command) => ({
  words: [...c.words],
  summary: c.summary.split(/(?<=\.) /)[0]!,
  params: c.params.filter(p => !p.unoffered).map(p => ({ name: p.name, required: p.required === true, ...(p.enum ? { enum: [...p.enum] } : {}) })),
  example: exampleOf(c),
});

export const MCP_SUMMARY = "Serve commands as tools to a coding agent over MCP (stdio): those of the way from the check to the kit, or with --all every one. Both offer guide steps and prompts to plan, check a run or review a saved kit result.";
/** `rightnow mcp --config`, in help and the catalog. */
export const MCP_CONFIG = "Print the MCP entry for an agent's host, then exit. Starts no server. It names this binary by its full path, or from npm the rightnow command (on Windows through cmd). Use --human to put mcpServers at the top level. With --json or automatic JSON output in an agent shell, read data.mcpServers. Codex config.toml needs TOML. Do not paste this JSON there.";
/** What the longer list adds, in help and the catalog. */
const MCP_ALL = "List every command as a tool, those for the log, separate kit steps and traces too. Without it, a tool that is not listed answers only if it just reads.";
const MCP_VERSION_ONLY = "Offer only rightnow_version. Use it to check the connection without signing in.";
const MCP_READ_ONLY = "Offer only the tools that read. None signs in, orders, downloads, measures, starts or changes anything. An existing sign-in is used to read runs and kits.";
const MCP_RUN_ONLY = "Offer only rightnow_version and rightnow_run_status. Each status call uses your sign-in to read one run. Use --workspace and --workspace-id from the original sign-in. The host can see these IDs.";
const MCP_PLAN_ONLY = "Offer only rightnow_version and rightnow_check_preview. Preview locally. No sign-in, file or GPU lookup. In Codex, keep --plan-only in args and list only these two tools in enabled_tools.";
/** The stdio entry is outside COMMANDS. Help, completion and the catalog share its options. */
export const MCP_HELP = {
  words: ["mcp"], summary: MCP_SUMMARY,
  params: [
    { name: "config", type: "boolean", description: MCP_CONFIG },
    { name: "all", type: "boolean", description: MCP_ALL },
    { name: "version-only", type: "boolean", description: MCP_VERSION_ONLY },
    { name: "plan-only", type: "boolean", description: MCP_PLAN_ONLY },
    { name: "read-only", type: "boolean", description: MCP_READ_ONLY },
    { name: "run-only", type: "string", description: MCP_RUN_ONLY },
    ...RUN_ONLY_PARAMS,
  ],
} as const;

/** A restricted host should only see the configuration that keeps its restriction. */
export function mcpHelpSubject(mode: McpMode): HelpSubject {
  if (mode === "full" || mode === "all") return MCP_HELP;
  return {
    words: MCP_HELP.words,
    summary: mode === "run-only" ? MCP_RUN_ONLY : mode === "plan-only" ? MCP_PLAN_ONLY : mode === "read-only" ? MCP_READ_ONLY : MCP_VERSION_ONLY,
    params: MCP_HELP.params.filter(p => p.name === "config" || p.name === mode ||
        (mode === "run-only" && RUN_ONLY_PARAMS.some(arg => arg.name === p.name)))
      .map(p => p.name === "config" ? { ...p, description: `Keep --${mode}. ${MCP_CONFIG}` } : p),
  };
}

/**
 * `rightnow --help`: Usage and one indented line, named groups with one short line each, and a family of commands (kit,
 * setup) as one entry whose own --help lists its members. Onboarding holds the first step only (setup), and the
 * sign-in and the guide sit under Configuration. The long sentences stay in
 * `--help --json`, the MCP tools and the catalog, where an agent reads them. Every command's first word is in exactly
 * one group (tests/cli.test.ts checks it). The screen holds fewer than 380 words (tests/first-help.test.ts): what few
 * people need on their first day is there by its name (BY_NAME), its line stands in its own --help, and the
 * environment has a page of its own (environmentHelp).
 */
export const HELP_GROUPS: readonly { title: string; items: readonly (readonly [string, string])[] }[] = [
  { title: "Commands", items: [
    ["check", "Check a model: can it start, and its At most figure."],
    ["optimize", "Get kernels generated for a Hugging Face model."],
    ["catalog", "What can be ordered today: GPUs, how many, loads, goals."],
    ["deploy", "Make a run's kit ready to serve here."],
  ] },
  { title: "Runs", items: [
    ["runs", "List your runs."],
    ["run", "Show one run: state, result, page. --watch follows it."],
    ["logs", "Show what a run is doing. --follow streams it."],
    ["withdraw", "Withdraw a run that has not started."],
    ["stop", "Print the run page, where a run is stopped."],
    ...(OWN ? [["connect", OWN.CONNECT_HELP.line] as const] : []),
  ] },
  { title: "Kits", items: [
    ["kit", "Pull, check, warm, verify, serve or roll back a kit."],
    ["update", "Take the newest kit of the run you serve."],
  ] },
  { title: "Measure", items: [
    ["doctor", "Read this machine: GPUs, driver, engine."],
    ["gpu-test", "Try tiny new kernels on this machine's own chip."],
    ["detect", "Read what serves your model today."],
    ["brief", "Write down in numbers what your server does today."],
    ["shape", "Describe a secret model by its sizes alone."],
    ...(MODELS ? [["models", MODELS.MODELS_HELP.line] as const] : []),
    ["bench", "Measure your engine's speed today."],
    ["trace", "Make and check a trace of your traffic."],
  ] },
  { title: "Onboarding", items: [
    ["setup", "Set up the coding agents on this computer, and sign in."],
  ] },
  { title: "Configuration", items: [
    ["login", "Sign in with a browser or a device code."],
    ["whoami", "Show the workspace you are signed in to."],
    ["logout", "Sign out here and ask RightNow to end the sign-in."],
    ["profile", "Keep separate workspace sign-ins on this machine."],
    ["guide", "Print the prompt to paste into a coding agent."],
    ["completion", "Print a shell completion script."],
    ["mcp", "Serve commands to a coding agent over MCP."],
    ["version", "Print the CLI's version."],
  ] },
];
/** On the first screen by name alone. `rightnow` in an agent's shell and each one's own --help keep its line. */
const BY_NAME: ReadonlySet<string> = new Set(["gpu-test", "detect", "brief", "shape", "models", "trace", "profile", "completion", "version"]);
/** `rightnow help environment`: what a person can set in the shell. */
const ENVIRONMENT = [
  ["NO_COLOR=1", "No colour."],
  ["RIGHTNOW_NO_BROWSER=1", "Use a device code for sign-in."],
  // One sign-in per folder: a folder of its own for each workspace keeps a sign-in in each.
  ["RIGHTNOW_CONFIG_DIR=PATH", "The sign-in's folder (full path), one per workspace."],
  ["RIGHTNOW_PROFILE=NAME", "Keep this local profile for model checks and runs."],
  ["RIGHTNOW_TOKEN", "Overrides the saved sign-in. Keep it private."],
  ["RIGHTNOW_KEYCHAIN=off", "Store the sign-in in a private file."],
  ["HTTPS_PROXY", "Use your network's HTTPS proxy."],
  ["NO_PROXY", "Comma-separated hosts that skip the proxy."],
  ["NODE_EXTRA_CA_CERTS", "File of extra CA certificates for HTTPS."],
  ["XDG_CACHE_HOME", "Private cache for kit checks on Linux."],
  ["RIGHTNOW_MODEL_DIR", "Kit model folder when --model is omitted."],
  ["MODEL", "Used only if RIGHTNOW_MODEL_DIR is also unset."],
] as const;

/**
 * One command as a person reads it in its own --help and in its group's: one short line (else its line in HELP_GROUPS),
 * a few more where they matter, the name of its argument, and per flag the value it takes ("" for none) and one line, in
 * the order a person reads them. The entries are in the order a person takes the steps, which is the order of a group's
 * list (kit: pull, check, warm, verify, serve, rollback). A sentence about a payment, a price or a measure is the
 * command's own, word for word. --help --json, the MCP tools and the catalog keep the full summary and descriptions.
 */
interface OwnPage {
  /** What it does, one short line each. */
  says: readonly string[];
  /** What follows "Usage: rightnow". */
  usage: string;
  /** The line a person types, with what they gave already in the place of the stand-in. */
  example(given?: string): readonly string[];
  /** The options a person chooses, the common ones first. Any other one of the command follows in the last group. */
  groups: readonly (readonly [string, Readonly<Record<string, readonly [string, string]>>])[];
}
interface PersonHelp {
  line?: string;
  more?: string;
  arg?: string;
  flags?: Readonly<Record<string, readonly [string, string]>>;
  /** What a person types, when it is not the agent's example without --json. */
  example?: string;
  /** The Usage line, when the one built from the params leaves out a flag a person must give (check's --count). */
  usage?: string;
  /** The whole page as a person reads it at their own terminal. A pipe, an agent's shell and --json keep the page above. */
  own?: OwnPage;
}

const WORKSPACE_FLAG = ["SLUG", "The workspace this must run in, by its slug."] as const;
const WORKSPACE_ID_SOURCE = "Match the ID under workspace from\n  rightnow whoami --json";
const READ_WORKSPACE_ID = ["ID", WORKSPACE_ID_SOURCE + "\nThe browser link can use a different ID.\nWith --workspace, both must match."] as const;
const DOWNLOAD_FLAGS = {
  "expect-kit": ["KIT_ID", "Keep the kit ID from the run. Stop if the signed kit differs."],
  workspace: ["SLUG", "Check the slug before downloading. Not with --post."],
  "workspace-id": ["ID", "Check the original API workspace before downloading. Not with --post.\n" + READ_WORKSPACE_ID[1]],
} as const;
// MODEL here is the environment variable, never the MODEL a command takes (a Hugging Face model id).
const MODEL_DIR_FLAG = ["DIR", "Model folder. If omitted, use RIGHTNOW_MODEL_DIR\n(else the MODEL environment variable)."] as const;
// The flag skips the check that keeps a kit off GPUs that serve, so its one caveat stays, word for word.
const UNREAD_GPUS_FLAG = ["", "Start even when this machine's GPU use could not be read,\nor when a screen is on the GPU.\nPass it only when no engine serves on these GPUs."] as const;
const ORDER_FLAGS = {
  ...modelsFlag(), ...recordFlag(),
  revision: ["COMMIT", "Use the full Hugging Face commit you chose.\nGive 40 lowercase hexadecimal characters."],
  gpu: ["KIND", "GPU type, such as b200, or here for this machine's.\n--gpu here reads this machine's GPU type and count.\nFor an unlisted GPU a check also sends maker, name, type, memory,\nfree memory and free disk.\nUp to four types, comma separated."],
  count: ["N", "How many GPUs of that type.\nNeeded unless each --gpu entry has its own,\nsuch as --gpu b200:1,h200:2."],
  "target-ms": ["MS", `The target, with --at-load: the ms per token a user should see (0.1 to ${TARGET_MS_MAX}).\nAn input and a stop rule, never a promise.`],
  "at-load": ["N", "With --target-ms: requests at once.\nrightnow catalog shows how many can be ordered today."],
  "usual-load": ["N", "Without a target: how many requests at once\nyour server usually has. For the Start page alone.\nA model that writes no text: how many in one call,\non GPUs that RightNow rents."],
  "yours-today": ["FILE", "A file rightnow bench wrote, sent as Yours today.\nNever called stock and never used for a price."],
  "today-gpu": ["KIND:N", "The GPUs of --yours-today (default: first --gpu)."],
  "today-engine": ["NAME", "The engine of --yours-today, as rightnow detect reads it."],
  "today-engine-version": ["V", "That engine's version, as rightnow detect reads it."],
  preference: ["WORD", "one that rightnow catalog lists, such as speed_per_user."],
  workspace: WORKSPACE_FLAG,
} as const;
const AS_ROOT_FLAG = ["", "In a root shell, run the kit's own programs as root.\nWithout it they run as an ordinary user."] as const;
const KIT_RUN_FLAGS = { model: MODEL_DIR_FLAG, run: ["", "Run here even with no terminal, as a process manager does."] } as const;
const KIT_FOLDER_HELP = "Keep the exact kit folder returned (kit_dir in JSON). Use it with the same model folder for verification and serving.\n" +
  "For a download, use a terminal without a local profile. Confirm the original workspace and run ID first.";
const KIT_START_HELP = "The example only previews the command.\n" +
  "Use the exact kit and model folders. A kit home can select a different kit after an update.\n" +
  "For a service, use the returned RightNow command. It checks the kit at each restart.\n" +
  "To start it, use your own Linux terminal outside the coding agent.\n" +
  "In that terminal, replace --json with --run. Ctrl-C stops it.";
const KIT_ASK_HELP = "Behind the double dash a kit's own server takes --port N.\n" +
  "One that takes texts or chats also takes these there:\n" +
  "--best-word answers with the likeliest word unless a request says else.\n" +
  "--name NAME is one more name for the model in a request.\n" +
  "--page https://a.site lets a web page at that address ask it.";

const ONE_WORKSPACE = ["SLUG", "Only in this workspace, by its slug."] as const;
/** What a person can ask of a run, for check and optimize alike. */
const OWN_ORDER = {
  "target-ms": ["MS", "A target, with --at-load: the milliseconds per token that one user sees. It is an aim, no promise."],
  "at-load": ["N", "How many requests at once the target is for."],
  "usual-load": ["N", "Without a target: how many requests at once your server usually has. A model that writes no text, on GPUs that RightNow rents: how many you send in one call. For the Start page alone."],
  focus: ["GOALS", "What the run aims for, the most important first, such as whole_answer,at_once:32."],
  sizes: ["SIZES", "The sizes your code sends, such as length:2048 for a text or rows:8-high:480-wide:640 for pictures. rows is how many go in one call, high and wide are a picture's pixels before the model's own image processor. Several need their share in percent, such as length:512@80."],
  answers: ["RULE", "How close the answers stay to the original's: identical, as_accurate or written."],
  preference: ["WORD", "What to make faster first. rightnow catalog lists the words."],
} as const;
const OWN_ORDER_MORE = [
  ["Your numbers today:", {
    "yours-today": ["FILE", "The file that rightnow bench wrote: how fast your own server is today."],
    "today-gpu": ["KIND:N", "The GPUs it was measured on."],
    "today-engine": ["NAME", "The engine it was measured on."],
    "today-engine-version": ["V", "That engine's version."],
  }],
  ["More:", {
    revision: ["COMMIT", "One exact commit of the model on Hugging Face, all 40 characters."],
    workspace: ONE_WORKSPACE,
  }],
] as const;

/** Nothing here writes a shell's file. */
const SWITCH_KEEP = "To keep it, put that line into your shell's own start file. In zsh it stands behind compinit.";
const PERSON_HELP: Readonly<Record<string, PersonHelp>> = {
  ...(OWN ? { connect: OWN.CONNECT_HELP } : {}),
  completion: {
    more: "Choose bash, zsh, fish or powershell. No files or settings change.\nUse --human to print the script in a pipe or a coding agent's shell. Review it before loading it.",
  },
  version: {
    more: "rightnow --version prints the same.\nFor CLI upgrade instructions, use the example below. The update command changes a kit.",
    example: "rightnow version --human",
  },
  doctor: { more: "Sends nothing.", flags: { for: ["MODEL", "Also say whether this machine is ready for this model (org/name)."] } },
  "gpu-test": {
    more: "For each GPU language found here it builds one tiny kernel, starts it on the chip and compares every answer.\n" +
      "It says what the chip just did, never that a model gets faster. Sends nothing and installs nothing.\n" +
      "Other programs on the GPU stay as they are. Ctrl-C ends what it started.",
    example: "rightnow gpu-test --dry-run",
    flags: {
      "dry-run": ["", "Print every command it would start, and what else uses the GPU. Starts none."],
      only: ["NAME,NAME", "Test only these languages, such as cuda,opencl."],
    },
  },
  bench: {
    line: "Measure the speed your engine serves today.",
    more: "It measures only a server that answers texts over an OpenAI-style\ncompletions address, no embeddings, speech or picture server.\nIt loads your engine. Never called stock and never used for a price.\nCtrl C stops measuring without replacing a saved result. Requests already sent may still finish.",
    flags: {
      url: ["URL", "The engine to measure, such as http://127.0.0.1:8000."],
      model: ["NAME", "The name the engine serves the model under."],
      loads: ["N,N", "Requests at once, comma separated (default 1,8,32)."],
      "input-tokens": ["N", "Words of input per request (default 512)."],
      "output-tokens": ["N", "Output tokens to ask per request (default 256)."],
      requests: ["N", BENCH_REQUESTS],
      seconds: ["SECONDS", BENCH_SECONDS],
      "api-key-env": ["NAME", "The environment variable that holds the engine's key."],
      out: ["FILE", "Where to write the numbers (rightnow-bench.v1 JSON)."],
      force: ["", "Replace --out if it exists."],
    },
  },
  detect: {
    more: "Reads only, sends nothing.",
    flags: { url: ["URL", "The engine to read, such as http://127.0.0.1:8000."], "api-key-env": ["NAME", "The environment variable that holds the engine's key."] },
  },
  brief: {
    more: "Reads your server's own counts and writes one short file of numbers for you to read.\n" +
      "No prompt, answer, address or name is in it. " + (SENDING_OPEN ? "Nothing is sent without --send." : "RightNow does not take these numbers today, so nothing is sent."),
    example: "rightnow brief --url http://127.0.0.1:8000",
    flags: {
      url: ["URL", "The server that runs your model today, such as http://127.0.0.1:8000."],
      say: ["FACTS", "What you know yourself, such as traffic.open_peak=3."],
      bench: ["", "Also measure how fast it answers. It loads your server. Needs --most-open."],
      "most-open": ["N", "With --bench: the most requests at once."],
      minutes: ["N", "With --bench: the most minutes, 1 to 7."],
      "api-key-env": ["NAME", "The environment variable that holds the server's key."],
      out: ["FILE", "The file to write. Default: rightnow-brief.json.\nWhat stands in it stays, and each later run adds to it."],
      "dry-run": ["", "Print what it would ask you and what it opens. Reads nothing."],
      send: ["FILE", SENDING_OPEN ? "Send this file to RightNow, as you read it. Needs --sha256." : "Not open. It only says so and sends nothing."],
      sha256: ["SHA256", "With --send: the digest printed with the file."],
      ...(SENDING_OPEN ? { workspace: ["SLUG", "The workspace that the numbers are for."] as [string, string],
        "workspace-id": ["ID", "Its ID. Without it nobody is asked about sending.\nBoth stand in rightnow whoami --json."] as [string, string] } : {}),
    },
  },
  shape: {
    more: "For a model that may not leave this machine. Sends nothing. Without a flag it asks the first question.",
    flags: { base: ["ORG/NAME", "The public model yours is made from. Then nothing is read."], "no-base": ["", "Yours is made from no public model."],
      model: ["FOLDER", "Your model's folder, with --no-base."], out: ["FILE", "The new file to write. Default: rightnow-shape.json."] },
  },
  ...(MODELS ? { models: MODELS.MODELS_HELP } : {}),
  guide: {
    more: "Read one step offline with --step N. If cut off, add --part 1.\n" + MODEL_CHECK_STEPS,
    flags: {
      plan: ["", "Print a short prompt for planning only. No project reads or service calls."],
      check: ["", "Compare the local guide with the guide on RightNow's site."],
      step: ["N", "Show the rules and one step. The last step includes the report."],
      part: ["N", "With --step, read a long step in parts. Start with 1. Read every part before acting."],
    },
    example: "rightnow guide",
  },
  "trace import": {
    line: "Make a trace from your request log (JSONL or CSV).",
    more: "No prompts or answers are copied. Explicit failures, HTTP errors, cancellations, timeouts and incomplete responses are skipped. Missing stream flags default to 1. Missing or invalid cache counts default to 0. Review the saved rows before sharing.",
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
    more: "The CLI reads the page twice. It generates arrival times and token lengths from aggregate counts. For actual requests, use trace import or trace record. Ctrl-C cancels the read and leaves the previous file alone.",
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
    more: "The listener forwards real requests and headers to your upstream. Confirm the address first. The file excludes prompts and answers. Missing request stream flags default to 0.",
    example: "rightnow trace record --upstream http://127.0.0.1:8000 --out trace.json",
    flags: {
      upstream: ["URL", "The engine to record, such as http://127.0.0.1:8000."],
      listen: ["ADDRESS", "Where to listen, loopback only (default 127.0.0.1:8001)."],
      seconds: ["SECONDS", "Accept requests for 10 to 86400 seconds (default 3600). Allow up to 10 more seconds for replies."],
      out: ["FILE", "Where to write the trace."],
      force: ["", "Replace --out if it exists."],
    },
  },
  "trace check": {
    line: "Check a trace against rightnow-trace.v1.",
    more: "The rate averages saved rows over the file duration. A stream flag records a request setting. It cannot confirm that a reply streamed.",
    arg: "TRACE_FILE",
  },
  "trace show": {
    line: "Preview the trace fields and request rows.",
    more: "The trace stays on this machine. The row limit only changes the preview.",
    arg: "TRACE_FILE",
    flags: { rows: ["N", "Show the first N rows (default 10). Use 0 for just the fields and column names."] },
  },
  login: {
    more: "The workspace owner presses Authorize. Without a browser, they enter\nthe code on the page, press Continue, then Authorize.\n" + LOGIN_DETAILS,
    flags: {
      wait: ["SECONDS", "Wait 0 to 900 s for the owner to press Authorize.\nA device code defaults to 600 s with terminal input,\n0 s for JSON or without terminal input.\nA new browser page allows 60 to 600 s."],
      label: ["NAME", "New sign-ins send this label.\nOnly the device code page shows it (--device)."],
      new: ["", "Start a new sign-in even when signed in."],
      request: ["", "Ask the owner to allow one direct order.\nThis access ends after one order and can expire sooner.\nOrdinary sign-in covers the catalog, checks and status.\nSigning in never pays."],
      device: ["", "Show a code to authorize instead of the browser (SSH)."],
      "no-browser": ["", "Show the link if a browser is available, else a code."],
      workspace: ["SLUG", "The workspace this sign-in must be in."],
    },
  },
  "profile save": {
    line: "Save a workspace under a new local name.",
    more: "Use the workspace slug and API ID from rightnow whoami in JSON format. Saving does not copy the current sign-in.\n" +
      "Choose a name starting with a lowercase letter, then lowercase letters, digits, dashes or underscores. Up to 32 characters.\n" +
      "Keep RIGHTNOW_PROFILE in this shell for model checks and runs. Sign in separately and confirm the workspace with rightnow whoami. RIGHTNOW_TOKEN takes precedence.\n" +
      "Use a separate terminal without a profile for kit commands.",
    flags: { workspace: WORKSPACE_FLAG, "workspace-id": READ_WORKSPACE_ID,
      environment: ["LABEL", "Optional local label. Use the same format as the profile name. This never changes the service address."] },
  },
  "profile list": { line: "List local profiles in your own terminal.", more: "Names stay out of JSON, pipes and coding agent output." },
  "profile show": { line: "Read a saved workspace in your own terminal.", more: "This does not check access. Run rightnow whoami with the profile selected to confirm it." },
  logout: {},
  whoami: {
    line: "Show the workspace this machine is signed in to.",
    own: {
      says: ["Show who is signed in here, and in which workspace."],
      usage: "whoami",
      example: () => ["whoami"],
      groups: [],
    },
    more: "This checks with RightNow. Use JSON for the workspace ID and slug. Confirm both before you resume a run.\n" +
      "can_request shows permission to order directly. An ordinary sign-in is enough for the catalog and checks.\n" +
      "If you use RIGHTNOW_CONFIG_DIR, use one folder per workspace and the same full path in each shell.\n" +
      "If RIGHTNOW_TOKEN has a value, it overrides the saved sign-in.",
    flags: { json: ["", "One JSON document on stdout. Run rightnow whoami --json"] },
  },
  optimize: {
    own: {
      says: ["Get kernels generated for your Hugging Face model and GPU.",
        "It shows what the run costs at most and opens its Start page.",
        "Only you can start it there. Nothing is charged before that."],
      usage: "optimize MODEL --gpu KIND [OPTIONS]",
      example: (model = "ORG/NAME") => ["optimize", model, "--gpu", "KIND"],
      groups: [["What you want:", {
        ...modelsFlag(),
        gpu: ["KIND", "The GPU type, such as b200, or here for this machine's. rightnow catalog lists them."],
        count: ["N", "How many GPUs of that type. One if you leave it out."],
        own: ["", "For a company: the run is on its own GPUs, not on GPUs that RightNow rents."],
        personal: ["", "For your own use, on your own computer's GPU. A machine that you rent counts as yours."],
        ...OWN_ORDER,
      }], ["With --gpu here:", {
        "no-lend": ["", "Only show the Start page. Without it this computer is lent to the run in this window, once you said yes."],
      }], ...OWN_ORDER_MORE],
    },
    more: "Confirm your workspace with rightnow whoami in JSON format. Replace ID and SLUG with its ID and slug.\nRun rightnow check to see At most. It sends your model ID and settings to RightNow. It creates no order.\nIf Next shows an optimize command for the run you want, use it once with every flag.\nThe CLI never pays or starts a run. Open the link once. Only the workspace owner pays or presses Start on that page.",
    arg: "MODEL",
    flags: { ...ORDER_FLAGS, ...modelsDigestFlag(),
      "workspace-id": ["ID", "Keep the ID from check. Confirm it with\n  rightnow whoami --json\nThe browser link can use a different ID."],
      "check-sha256": ["SHA256", "Keep this command's value. The Start wait has its own."],
      "start-sha256": ["SHA256", "Check the original Start address."],
      "start-only": ["", "Prepare the review page from check. Only the owner can press Start."],
      prepared: ["SHOWN", "Keep it as check printed it. The Start page\nshows what that check answered."],
      "start-attempt": ["ATTEMPT", "Use only with the original status wait."],
      "payment-shown": ["", "Use only when the status wait returned it."],
      until: ["done", "Keep it only on the wait that carries it.\nIt waits for Start, then follows the run."],
      "news-exit": ["0", "Keep it only on the wait that carries it."],
      wait: ["", "Run the status command shown with Start once.\nOnly a pending check can offer another read.\nAdding --wait yourself can submit a request."] },
    usage: "Usage: rightnow optimize [OPTIONS] MODEL --gpu KIND --count N",
  },
  check: {
    own: {
      says: ["See whether a model can run on a GPU type and what a run costs at most.",
        "It sends the model's name and your settings to RightNow. It orders nothing."],
      usage: "check MODEL --gpu KIND [OPTIONS]",
      example: (model = "ORG/NAME") => ["check", model, "--gpu", "KIND"],
      groups: [["What you want:", {
        ...modelsFlag(),
        gpu: ["KIND", "The GPU type, such as b200, or here for this machine's. Up to four, such as b200:1,h200:2."],
        count: ["N", "How many GPUs of that type. One if you leave it out."],
        own: ["", "For a company: the run is on its own GPUs, not on GPUs that RightNow rents."],
        personal: ["", "For your own use, on your own computer. A machine that you rent counts as yours. The answer says whether such a run can start."],
        between: ["HOURS", "With --own or --personal: the hours in which that computer may be used, by its own clock, as 20:00-06:00."],
        ...OWN_ORDER,
        "dry-run": ["", "Only show what would be sent. Nothing leaves this machine."],
      }], ...OWN_ORDER_MORE, ["If the model's owner wants your signature first:", {
        wait: ["", "Look again until you signed, then show the check."],
        timeout: ["SECONDS", "How long --wait looks again. Default 600, at most 3600."],
      }]],
    },
    more: "Add --dry-run to see the proposed check locally. Nothing is sent.\nOtherwise it sends your model ID and settings to RightNow to check fit and show At most. It creates no order. A public model needs no sign-in to be checked. A private model and a run need one. A key for a server cannot check a model.\nUse the workspace ID and slug from whoami to stay in the same workspace.",
    arg: "MODEL",
    flags: {
      "dry-run": ["", "Preview locally. Nothing is sent, and no sign-in or file is read.\n--gpu here reads this computer's GPU. Leave out --yours-today.\nEach preview starts fresh. Edit your full --dry-run command.\nWorkspace, fit and cost stay unchecked."],
      personal: ["", "A run on your own computer's GPU, for your own use.\nA machine that you rent counts as yours.\nThe check says whether it can start there."],
      "body-sha256": ["SHA256", "For a coding agent: send only the check\nwhose preview was answered with a yes."],
      why: ["WORDS", "Why this GPU and this target, for the Start page alone,\nas gpu:WORD,target:WORD or one of the two.\nFor gpu: named_by_person, least_that_fits.\nFor target: named_by_person, from_their_measurement."],
      wait: ["", "For a model whose owner wants your signature first:\nlook again until you signed, then show the check."],
      timeout: ["SECONDS", "How long --wait looks again.\nDefault 600, at most 3600."],
      ...ORDER_FLAGS, "workspace-id": READ_WORKSPACE_ID,
    },
    usage: "Usage: rightnow check [OPTIONS] MODEL --gpu KIND --count N",
  },
  catalog: { more: "Read it first. It sends no model name and creates no order.\nWithout a sign-in it reads RightNow's public list, with the goals of a run.\nWhere RightNow gives none, it names the public page with what can start today." },
  withdraw: {
    more: "Before payment, withdraw on the run page or confirm in your own terminal. Withdrawal cannot be undone.\nFor terminal withdrawal, sign in with\nrightnow login --request\nAgents, pipes and --json only return the run page. Check the workspace and run ID there.",
    arg: "RUN_ID",
    flags: { workspace: ["SLUG", "Check this workspace before a terminal withdrawal.\nFor a page link, only the status check uses this slug."],
      "workspace-id": ["ID", "Check the original ID before a terminal withdrawal.\nFor a page link, only the status check uses this ID.\n" + WORKSPACE_ID_SOURCE] },
  },
  stop: {
    more: "If our records show that our side failed,\nyour payment comes back to your balance by itself.\nYou don't need to press Stop for that.\nA run is stopped on its run page only. This sends nothing. Check the workspace, run ID and any charge on the page before deciding.",
    arg: "RUN_ID",
    flags: { workspace: ["SLUG", "Keep this workspace for the status check. The link does not check it."],
      "workspace-id": ["ID", "Keep the original ID for the status check only.\n" + WORKSPACE_ID_SOURCE] },
  },
  runs: {
    own: {
      says: ["Show your runs, the newest first."],
      usage: "runs [OPTIONS]",
      example: () => ["runs", "--state", "running"],
      groups: [["Options:", {
        state: ["STATE", "Only runs in this state, as the table names it, such as running."],
        limit: ["N", "How many runs to show at most."],
        after: ["CURSOR", "Older runs. The list prints the whole line for it."],
        workspace: ONE_WORKSPACE,
      }]],
    },
    more: "Read one page at a time. Confirm the workspace and exact run ID before following a run.",
    flags: {
      workspace: WORKSPACE_FLAG, "workspace-id": READ_WORKSPACE_ID,
      after: ["CURSOR", "Read one older page with permission.\nUse the cursor from the previous page.\nKeep the same workspace and filters."],
    },
  },
  run: {
    own: {
      says: ["Show one run: its state, its result and its kit.", "rightnow runs lists your runs."],
      usage: "run RUN_ID [OPTIONS]",
      example: (id = "RUN_ID") => ["run", id, "--watch"],
      groups: [["Common:", {
        watch: ["", "Follow the run until it ends. Ctrl-C stops following, and the run goes on."],
        open: ["", "Open the run's page in your browser."],
      }], ["In a script:", {
        wait: ["", "Wait until something changes, then show the run."],
        until: ["done", "With --wait: wait until the run ends or needs you."],
        timeout: ["SECONDS", "How long --wait waits. Default 10 minutes, or 24 hours with --until done."],
      }], ["More:", {
        workspace: ONE_WORKSPACE,
        "save-resume": ["NAME", "Keep this run under a name for 30 days."],
        resume: ["NAME", "Show the run that you kept under this name."],
        "agent-config": ["", "With --resume: print an entry that lets your coding agent read this one run."],
      }]],
    },
    line: "Show one run: its state, result, kit and page.",
    more: "To resume, use the same run ID, workspace slug and workspace ID.",
    arg: "RUN_ID",
    flags: {
      watch: ["", "Follow the run and its kit.\nThe kit is in the run's price.\nUse separately from --wait, --until and --timeout.\nCtrl-C stops local updates."],
      wait: ["", "Wait until the run moves, then print it."],
      until: ["done", "With --wait, follow the run to the end.\nReturns early for a new Start or payment step\nor when the time limit is reached."],
      timeout: ["SECONDS", "Default wait is 10 minutes for one change\nor 24 hours with --until done."],
      "status-only": ["", "Review the state without links or actions.\nUse without --watch, --wait, --until,\n--timeout or --open."],
      open: ["", "Open the run's page in this computer's browser."],
      workspace: WORKSPACE_FLAG,
      "workspace-id": READ_WORKSPACE_ID,
      "save-resume": ["NAME", "Save this read for 30 days or until sign-out.\nKeep both workspace values and all checks.\nUse your own terminal without --wait or --watch."],
      resume: ["NAME", "Read the saved run once from the same profile.\nUse this instead of a run ID in your own terminal."],
      "agent-config": ["", "With --resume, print one MCP entry for status.\nKeep it private. It includes the run ID, workspace\nID, slug and checks. No settings are written."],
      revision: ["COMMIT", "Check the original model commit on this run.\nUse all 40 lowercase hexadecimal characters.\nKeep this option when resuming."],
      "run-model-sha256": ["SHA256", "Keep this value and --revision together.\nChecks the selected model locally on this run."],
      "run-page-sha256": ["SHA256", "Keep this value from the original run command.\nA changed or missing run page stops this read."],
      "run-settings": ["VALUE", "Keep this value when you resume. It checks the settings already seen on this run."],
      "question-shown": ["ID", "With --wait, keep this value from the line that named it. That question was shown already."],
      told: ["WORD", "With --wait --until done, keep this value from the line that named it. That news was told already."],
      heard: ["NUMBER", "With --wait --until done, keep this value from the line that named it. News up to it was told."],
      "news-exit": ["0", "With --wait --until done, end with 0 at news of a run that goes on."],
    },
    example: "rightnow run --workspace-id ID RUN_ID --watch",
  },
  logs: {
    own: {
      says: ["Show what a run is doing: its stages, its steps and how long is left.", "It only reads."],
      usage: "logs RUN_ID [OPTIONS]",
      example: (id = "RUN_ID") => ["logs", id, "--follow"],
      groups: [["Common:", {
        follow: ["", "Keep reading as the run goes on. Ctrl-C stops reading, and the run goes on."],
        tail: ["N", "Only the last N events. Default 100."],
        search: ["TEXT", "Only events with this text."],
        source: ["SOURCE", "box for the run, host for its setup and delivery."],
      }], ["More:", {
        limit: ["N", "One page of 1 to 200 events, from the first event on."],
        after: ["CURSOR", "The page after that one."],
        workspace: ONE_WORKSPACE,
      }]],
    },
    line: "Show what a run is doing: its stages, steps and how long is left.",
    more: "Reads only. To resume, use the same run ID, workspace slug and workspace ID.\nSource and search filters can hide failures.",
    arg: "RUN_ID",
    flags: {
      follow: ["", "Keep reading as the run posts.\nStops with Ctrl-C (the run goes on)."],
      "poll-after": ["SEC", "Wait 1 to 30 seconds before one read.\nUse the previous poll_after_s and the original\n--workspace-id. Keep the cursor and filters.\nFor longer pauses, wait outside the CLI.\nUse without --follow."],
      tail: ["N", "Show only the last N events (default 100)."],
      limit: ["N", "Read one page of 1 to 200 events before filters.\nStart at the first event of the latest attempt\nor continue with --after.\nUse without --tail or --follow."],
      source: ["SOURCE", "Choose box for the run or host for setup and delivery.\nEvents with an unknown source stay visible."],
      search: ["TEXT", "Search the selected events locally after --tail or --limit.\nIgnores case. Keep the same search when you resume."],
      after: ["CURSOR", "Use the cursor from the last log page.\nIn JSON, look under data for the next field.\nWait poll_after_s seconds before resuming."],
      workspace: WORKSPACE_FLAG,
      "workspace-id": READ_WORKSPACE_ID,
    },
    example: "rightnow logs --workspace-id ID RUN_ID --follow --after=CURSOR",
  },
  "kit pull": {
    line: "Download a kit and check its signature and every file.",
    more: "Installs nothing. " + KIT_FOLDER_HELP + "\n" +
      "A single checked copy for this run can be reused without asking RightNow. Workspace checks and keys for servers always ask.\n" +
      "RightNow limits the downloads of a run's kit in an hour. A folder that kit check finds whole needs no new one.\n" +
      "A copy works on your other Linux machines with the same GPU type and engine version. Copy the exact kit folder whole, with its hidden files and file modes. It must belong to the user who runs rightnow there, and no other user may write to it. kit check, warm, verify and serve need no sign-in there.\n" +
      "For a machine without internet, rightnow kit pack KIT_DIR makes one file of it.\n" +
      "On Linux, rightnow update KIT_HOME --check --no-send reads whether the run has a newer kit. It switches nothing.\n" +
      "If the kit fails a check, the error code stays here unless you use --post.\n" +
      "A kit that your own Python uses is put in folders closed for writing, so that nothing lands in it by accident. To remove one on Linux or macOS: chmod -R u+w FOLDER, then delete the folder.\n" +
      "Allow outbound HTTPS on port 443 to www.rightnowai.co for access, and to kits.rightnowai.co and storage.googleapis.com for the kit. Keep the download link private.",
    arg: "RUN_ID",
    flags: { dir: ["DIR", "Kit home. Defaults to the current folder. Use a separate folder for each run."], gpu: ["KIND", "The GPU type whose kit to pull (default: the run's best fit)."],
      refresh: ["", "Ask RightNow for the current kit and check access even with a checked local copy."], ...DOWNLOAD_FLAGS,
      post: ["", "Tell RightNow the error code of a refused kit."], "no-send": ["", "The default."] },
  },
  "kit status": {
    line: "Show the current and previous kits in a local kit home.",
    more: "Reads signed files and saved model metadata. No new verification runs. This does not check running services or hardware.\n" +
      "With permission, use --process on Linux to compare a local deploy record with the current and previous kit and model folders. A matching process cannot confirm which version serves traffic.\n" +
      "A kit folder in that home is read as the home. One that no home names is read by itself.\n" +
      "To check a background verification on Linux, use the exact downloaded folder instead of the home.\nrightnow kit status KIT_DIR --progress",
    flags: {
      progress: ["", "Check the verification process with permission.\nUse the exact kit folder without --history or\n--process. This does not confirm a result."],
      "poll-after": ["SEC", "Wait 1 to 30 seconds before one status read.\nUse --progress or --process without --history.\nCtrl-C cancels only the status read."],
    },
    arg: "KIT_HOME or KIT_DIR",
  },
  "kit check": {
    line: "Check a pulled kit, and whether it fits this machine.",
    more: "Runs nothing. A folder name can match even when the weights differ. Use kit verify to test answers and speed on your GPUs.",
    arg: "KIT_DIR",
    flags: { model: ["DIR", "The folder with the model's weights. Its name can indicate the revision."] },
  },
  "kit warm": { line: "Run the kit's warm step once, before traffic.", arg: "KIT_DIR", flags: { model: MODEL_DIR_FLAG, "allow-unread-gpus": UNREAD_GPUS_FLAG } },
  "kit verify": {
    line: "Test on your own GPUs that the kit is faster and its answers hold.",
    more: "To start one: rightnow kit verify --model MODEL_DIR KIT_DIR\n" +
      "It runs your engine without the kit, then with it. A first look takes some minutes. --whole takes longer and is certain.\n" +
      "Use idle GPUs for a new check. The example reads status or a saved result. Results stay local unless you use --post.\n" +
      "Saved results stay on the original machine under the same system account. Signing in to a workspace does not restore them.\n" +
      VERIFY_CACHE_HELP,
    arg: "KIT_DIR",
    flags: {
      model: MODEL_DIR_FLAG,
      "no-send": ["", "Keep this check local. Cannot be used with --post, --report-sha256 or --retry-report."],
      post: ["", "Send the numbers to the run."],
      whole: ["", "The whole test, which also says how much faster for certain. Without it a kit gets a first look of a few minutes. An older kit has one test, the whole one."],
      second: ["DIR", "Only for a kit that names a second model, as kit check says: the folder where you downloaded it. Give it once."],
      beside: ["URL", "A first look beside your own server of the same model that runs on this machine already, such as http://127.0.0.1:8000. It runs on and gets made-up requests. You are asked first."],
      "key-from": ["NAME", "With --beside, where your server asks for a key: the name of the variable that holds it, never the key."],
      yes: ["", "With --beside, start without the question. Only for you, at your own terminal."],
      agreed: ["CODE", "With --beside, or while something else uses the GPU. Only for a coding agent after your yes: the code that its first call gave. It counts once, within 24 hours."],
      last: ["", "Read progress or a saved result without measuring again. Use the same kit folder and --model. A running check keeps its reporting choice."],
      "report-sha256": ["SHA256", "With --last --post, send only the report you reviewed. Copy its SHA256 from the saved check."],
      "retry-report": ["", "Retry one unconfirmed send after reviewing the same report. Requires --last, --post, --model and --report-sha256."],
      workspace: ["SLUG", "For a reviewed Send, keep the original slug\nand --workspace-id together. Omit both for a local read."],
      "workspace-id": ["ID", "Check the API workspace ID and slug from whoami\nbefore sending. Requires --last, --post, --model\nand --report-sha256."],
      detach: ["", "Linux only. Run in the background, read it with --last."],
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
      "as-root": AS_ROOT_FLAG,
    },
  },
  "kit serve": { line: "Run the engine with the kit, in the foreground.", more: `${KIT_START_HELP}\n${KIT_ASK_HELP}`, arg: "KIT_DIR [-- ENGINE_ARGS]...", flags: { ...KIT_RUN_FLAGS, "as-root": AS_ROOT_FLAG, second: ["DIR", "Only for a kit that names a second model. Give it once, here or to kit verify."],
    agreed: ["CODE", "Only in the line that a start gives you for a service,\nafter your yes to a start without the kit's check."] } },
  "kit rollback": {
    line: "Go back from the kit to your own engine.",
    more: "A kit with its own test starts nothing here: it prints the steps\nback to your own server or your own code.\nA kit of the older form runs the stock engine in the foreground.\n" +
      "Stop the existing server before reusing its port.\n" +
      "To select the previous kit, see rightnow update --back --help.\n" + KIT_START_HELP,
    arg: "KIT_DIR [-- ENGINE_ARGS]...", flags: KIT_RUN_FLAGS,
  },
  "kit manifest": {
    line: "Print a Kubernetes Deployment and Service for the kit.",
    more: "Save the output to kit.yaml. Nothing is applied.\n" +
      "Both stock and optimized pods run as a non-root user. Set a numeric user ID in the image with read access to both volumes and write access to /tmp.\n" +
      "An optimized kit also needs a signed rightnow CLI that supports kit verify --no-send. The 2.6.19 release lacks this flag.\n" +
      "For optimized pods, use a writable, root-owned /tmp with the sticky bit set and space for a private kit copy and caches. Let the pod create /tmp/rightnow.\n" +
      "At every start, an optimized pod verifies a fresh copy locally on its GPUs before serving. If verification fails, that pod serves nothing, not even stock. (On one machine, kit serve --run serves stock after an engine upgrade.) Fix the volume or image before restarting.\n" +
      "The Service does not limit who can connect. Use a NetworkPolicy to restrict access to trusted clients.\n" +
      "Keep the kit and model volumes read-only. Keep credentials out of the manifest.\n" +
      "A stalled rollout does not roll back automatically. Record the current revision and keep its kit and model volumes unchanged.\n" +
      "This workflow has not been tested on a GPU.",
    arg: "KIT_DIR",
    flags: {
      image: ["REF", "Use registry/repo@sha256:DIGEST with 64 lowercase hexadecimal digits."],
      cli: ["PATH", `Absolute path of rightnow inside the image (default ${POD_CLI}). In Git Bash, prefix the command with MSYS_NO_PATHCONV=1 to keep --cli paths unchanged.`],
      name: ["NAME", "The Deployment's and Service's name."],
      namespace: ["NS", "The namespace (default: kubectl's current one)."],
      replicas: ["N", "How many pods, 1 to 64 (default 1)."],
      "kit-claim": ["CLAIM", "The volume claim with the kit folder (default rightnow-kit)."],
      "model-claim": ["CLAIM", "The volume claim with the weights (default rightnow-model)."],
    },
  },
  "kit pack": {
    line: "Put a kit into one file for a computer without internet.",
    more: "In the file: the kit as RightNow signed it, the rightnow program for that computer, and a page.\n" +
      "The page has the one line that unpacks and checks the kit there, and lists what else to bring.\n" +
      "The kit keeps its run permissions, also when you pack it on Windows.\n" +
      "No sign-in, no key and no computer name goes in.\n" +
      "The program comes from releases.rightnowai.co over HTTPS, and its signature is checked. Without that way out the kit is packed alone, and the answer says how to bring the program.",
    arg: "RUN_ID or KIT_DIR",
    flags: { out: ["FILE", "The file to write. Default: rightnow-kit-ID.tar here.\nA file that is there is never replaced."],
      arch: ["ARCH", "x64 or arm64, where the kit does not say it. Default: x64."],
      // This command has no --post, so its workspace checks name none.
      workspace: ["SLUG", "Check the slug before downloading."],
      "workspace-id": ["ID", "Check the original API workspace before downloading.\n" + READ_WORKSPACE_ID[1]] },
  },
  deploy: {
    line: "Take a run's kit to ready to serve on this machine.",
    more: KIT_FOLDER_HELP + "\n" +
      "While verification runs, use the exact returned status command. It cannot change the original reporting choice. Measurements and error reports stay here unless you use --post. It never stops a server.\n" +
      "--start requires your own terminal, even with --yes.\n" +
      "For a process manager, use the verified kit and model folders with\n" +
      "rightnow kit serve KIT_DIR --run --model MODEL_DIR",
    arg: "RUN_ID",
    flags: {
      dir: ["DIR", "Defaults to ~/rightnow/RUN_ID. To reuse a download from kit pull, pass its exact kit folder."],
      model: ["DIR", "The model's folder (default: the one kit check finds)."],
      "resume-kit": ["VERIFY_REF", "Read the original verification using the returned reference and folders."],
      gpu: ["KIND", "The GPU type to deploy for (default: the run's best fit)."],
      ...DOWNLOAD_FLAGS,
      post: ["", "Send the measurements of a new check, or its error code, to the run."],
      "no-send": ["", "The default. A running check keeps its reporting choice."],
      on: ["here|rightnow", "here (default). rightnow is refused: RightNow does not host kits."],
      start: ["", "Start the verified kit, as deploy's ready lines say."],
      yes: ["", "Goes with --start: you said yes to starting the kit."],
      port: ["PORT", "With --start: the port to start the kit on."],
      stop: ["", "Stop this kit only. Exit 7 means still stopping. Check the process before starting stock."],
    },
  },
  update: {
    // The install line stays whole on a line of its own, so a person copies it as it is.
    more: `Use --check first. It leaves both kit folders unchanged.\nVerify on idle GPUs. The target kit must pass on the same model folder before switching, including with --back.\n` +
      `For the stock engine, see rightnow kit rollback --help.\n` +
      `For RightNow CLI upgrades, see rightnow version --human\n${upgradeHelp}`,
    arg: "KIT_DIR",
    flags: {
      model: MODEL_DIR_FLAG,
      check: ["", "Look for a newer kit. On Linux, check this machine before suggesting Serve. Changes nothing."],
      back: ["", "Select the previous kit locally. Use the model folder verified with that kit.\nStarts nothing. Running servers stay unchanged. Check the GPU before serving."],
      "expect-previous": ["KIT_ID", "With --back, restore only this kit. Name the current kit folder, so both IDs must match."],
      "expect-kit": ["KIT_ID", "Use this kit ID with the exact current kit folder. Review the offer from --check first."],
      "from-selection": ["REF", "Keep the original reference and the same kit and model folders."],
      "from-offer": ["REF", "Keep this reference with --from-selection. Use the exact command from --check after you approve the new kit."],
      "retry-check": ["", "Review the failed or interrupted check first. Approve GPU use again before retrying. This leaves the current kit selected and sends no report."],
      "finish-update": ["REF", "After verification passes, approve the switch before using the original finish command."],
      "no-verify": ["", SKIP_VERIFY_HELP],
      "no-send": ["", "The default. A running check keeps its reporting choice."],
      detach: ["", "Start a check in the background. Read it with kit verify --last on the new kit and the same --model. Repeating update can switch kits."],
      post: ["", "Send the new kit's verify numbers, or its error code, to the run."],
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
    },
  },
  // Not a command of COMMANDS: main.ts prints its help through commandHelp, with the same Usage and Options.
  mcp: {
    more: "Your host starts it over stdio. The tool list comes in one reply.\n" +
      "It names the tools from the check to the kit. Add --all for every tool.\n" +
      "Look for guide steps in your host's resources.\n" +
      "Prompts include rightnow_plan, rightnow_continue and rightnow_review_kit.\n" +
      "Choosing a prompt grants no permission to act.",
    flags: { config: ["", MCP_CONFIG], all: ["", MCP_ALL], "version-only": ["", MCP_VERSION_ONLY], "plan-only": ["", MCP_PLAN_ONLY], "read-only": ["", MCP_READ_ONLY],
      "run-only": ["RUN_ID", "Read one run with your sign-in. For the required workspace and optional checks, use --run-only --help."],
      workspace: ["SLUG", RUN_ONLY_PARAMS[0].description], "workspace-id": ["ID", RUN_ONLY_PARAMS[1].description],
      revision: ["COMMIT", RUN_ONLY_PARAMS[2].description], "run-model-sha256": ["HASH", RUN_ONLY_PARAMS[3].description],
      "run-page-sha256": ["HASH", RUN_ONLY_PARAMS[4].description], "run-settings": ["CHECK", RUN_ONLY_PARAMS[5].description] },
    example: "rightnow mcp --config --human",
  },
  "setup agent": {
    line: "Set up the coding agents on this computer, and sign in.",
    more: "Run it in your own terminal. It shows each file that it would write and asks once. Enter writes nothing.\nBack again: rightnow setup --remove. What you changed in those files stays. No key and no sign-in goes into them.\nWith --target claude it writes the Claude Code skill alone. Claude Code setup checks your sign-in with RightNow, even in a dry run. It keeps existing permissions. A new sign-in uses ordinary access.\nFor a new run, authorize rightnow login --request separately if needed.\nThe Codex preview can show your CLI path. By default, only rightnow_version is enabled. It never signs in.",
    flags: {
      target: ["AGENT", "Use claude for its skill alone, or codex to preview MCP settings. By default, every agent that it finds here."],
      workspace: ["SLUG", "The workspace to sign in to, when it signs in."],
      "dry-run": ["", "Say what it would change, and change nothing."],
      "plan-only": ["", "Preview local planning in Codex only. The host may retain typed settings."],
      remove: ["", "Take away what it wrote, and nothing else."],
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

/**
 * The way from nothing to a run, as an agent reads it first: it reads the beginning of an answer, and forty commands that
 * begin with version told it nothing. The person's yes comes before anything is sent, and Start stays the person's.
 */
const START_HERE = [
  { do: "Read what can be ordered today. No sign-in.", run: "rightnow catalog --json" },
  { do: "Ask. This sends nothing and needs no sign-in. Show the person data.ask word for word, with no other question beside it, and wait for their yes.",
    run: "rightnow check ORG/NAME --gpu KIND --count N --dry-run --json" },
  { do: "After the yes, check whether it fits and what it can cost at most. SHA is data.body_sha256 of the first answer. If the answer asks for a sign-in, run rightnow login --json, the person approves it, and then run the same check again: it shows the workspace, and its next is the line to run after their yes. To order you always need one.",
    run: "rightnow check ORG/NAME --gpu KIND --count N --body-sha256 SHA --json" },
  { do: "Run the rightnow optimize line that this check gives in next, exactly as it is, after its own question to the person. It prepares a page. Only the person presses Start and pays there. A kit line before it gets a kit that they already have.",
    run: "the argv in next of the check that starts with rightnow optimize" },
] as const;
const BEGIN = {
  start_here: START_HERE,
  ...(OWN ? { on_their_own_gpus: OWN.OWN_START } : {}),
  guide: "The whole way on one page: rightnow guide --json",
  for_people: "For text that a person reads, add --human.",
} as const;

/** `rightnow` alone, for an agent: the first steps, then what there is, one line each. The text is the same help as ever. */
export const firstAnswer = (): Result => ({ command: "help", text: helpText(), data: { ...BEGIN,
  commands: Object.fromEntries(HELP_GROUPS.map(g => [g.title, Object.fromEntries(g.items)])),
  details: "All commands with their options: rightnow --help --json. One command: rightnow COMMAND --help --json", version: VERSION } });

/** Help as a result: the text for a person, the commands as JSON under --json. */
export function helpResult(cmds: readonly Command[], text: string, selection?: Selection): Result {
  return { command: "help", data: { ...(cmds.length === COMMANDS.length ? BEGIN : {}), version: VERSION, commands: cmds.length === COMMANDS.length ? [...COMMANDS, MCP_HELP as unknown as Command].map(briefEntry) : cmds.map(c => helpEntry(c, selection)), ...(cmds.length === COMMANDS.length ? { details: "rightnow COMMAND --help --json" } : {}), ...(cmds.length === COMMANDS.length ? { mcp: { words: ["mcp"], summary: MCP_SUMMARY } } : {}) }, text };
}

export function focusedHelp(cmd: Command, selection?: Selection): Result {
  return helpResult([cmd], commandHelp(cmd, undefined, { selection }), selection);
}

/** The rows every help ends its options with: --json is for agents, a person never needs it. */
const JSON_ROW = ["--json", "One JSON document on stdout, for agents."] as const;
const HELP_ROW = ["-h, --help", "Show this message and exit."] as const;
const SAME_CLI = "Multiple installs? Use this CLI's full path in place of rightnow.";

/** Use the terminal attached to help. Redirection and an unknown width keep the standard layout. */
const helpWidth = () => terminalWidth(process.stdout.isTTY ? process.stdout.columns : undefined);

function wrap(text: string, width: number, keepArgs = true, firstWidth = width): string[] {
  return text.split("\n").flatMap((para) => {
    if (para.length <= firstWidth) return [para];
    const lines = [""];
    // Keep a placeholder in a path (~/rightnow/<run id>) or a usage argument ([-- ENGINE_ARGS]...) together.
    const words = keepArgs ? para.match(/rightnow (?:login(?: --request)?|whoami --json)(?= |$)|\S*<[^<>]+>\S*|\[[^\]]+\]\S*|--\S+ [A-Z_]+(?= |$)|\S+/g) ?? [] : para.split(" ");
    for (const w of words) {
      const last = lines.length - 1;
      if (lines[last] && lines[last]!.length + 1 + w.length > (last === 0 ? firstWidth : width)) lines.push(w);
      else lines[last] = lines[last] ? `${lines[last]} ${w}` : w;
    }
    // Keep the last word with its neighbour. If this strands another word, balance that line too.
    let tail = lines.length - 1, word = words.length - 1;
    while (keepArgs && tail > 0 && lines[tail] === words[word]) {
      const prev = words[word - 1]!;
      const moved = `${prev} ${lines[tail]}`;
      if (!lines[tail - 1]!.endsWith(" " + prev) || moved.length > width) break;
      lines[tail - 1] = lines[tail - 1]!.slice(0, -prev.length - 1);
      lines[tail] = moved;
      tail--;
      word -= 2;
    }
    return lines;
  });
}

/** Examples stay on one logical line to copy, even when the terminal must scroll or wrap them. */
function exampleLine(cmd: string, columns: number): string {
  return cmd.length > columns - 2 ? cmd : `  ${cmd}`;
}
const labelled = (label: string, cmd: string, columns: number) =>
  label.length + cmd.length <= columns ? [label + cmd] : [label.trimEnd(), exampleLine(cmd, columns)];

// Show a local lookup, never scan PATH, run another copy or print a private path here.
function copyCheck(columns: number): string[] {
  const powershell = process.platform === "win32" && !process.env.MSYSTEM;
  return [
    ...wrap(powershell ? "Default rightnow in PowerShell" : "Default rightnow in this shell", columns),
    exampleLine(powershell ? "(Get-Command rightnow).Path" : "command -v rightnow", columns),
    ...wrap("If you see a launcher, an alias or no path, confirm the copy first. Use the full path you trust. Add --help to the command. Check the flag and its listed values. Stop if a required flag or value is missing.", columns),
  ];
}

function codexExample(columns: number, full = EXAMPLES["setup agent"]!): string {
  // Select the short form before quoting an installation path or preserving --human.
  const short = helpExample(full, false).length > columns && groupOf("setup").length === 1;
  const terminal = process.stdout.isTTY === true;
  const line = helpExample(short ? full.replace(" setup agent ", " setup ") : full, terminal);
  // Compact plain-text help can name the flags separately. A terminal keeps a copyable command.
  return !terminal && line.length > columns && line.startsWith("rightnow setup --target ")
    ? "For rightnow setup, add\n" + wrap(line.slice("rightnow setup ".length), columns - 2).map(part => "  " + part).join("\n")
    : line;
}

function codexPreview(columns: number): string[] {
  return ["Preview Codex without signing in", exampleLine(codexExample(columns), columns), ""];
}

function claudePreview(columns: number, explain = false): string[] {
  const plain = "rightnow setup --target claude --dry-run";
  const terminal = process.stdout.isTTY === true;
  const example = helpExample(plain, terminal);
  const plan = helpExample(CLAUDE_PLAN_PREVIEW, terminal);
  return [
    ...wrap("Plan in Claude Code without signing in to RightNow. Preview the MCP settings. Keep the CLI path private.", columns),
    ...(terminal || columns >= plan.length ? [exampleLine(plan, columns)] :
      ["For rightnow mcp, add", "  --config --plan-only --human"]),
    "",
    ...wrap(explain ? "Preview Claude Code setup. This checks your sign-in with RightNow." : "Preview Claude Code setup", columns),
    ...(example !== plain || columns >= example.length ? [exampleLine(example, columns)] :
      ["For rightnow setup, add", "  --target claude --dry-run"]),
    "",
  ];
}

function keyRows(rows: readonly (readonly [string, string])[], columns: number, width = Math.max(...rows.map(([k]) => k.length)), commands = false): string[] {
  // Stack keys above their descriptions when there is too little space for a second column.
  if (columns - width - 4 < 24) {
    return rows.flatMap(([key, value]) => {
      // In the main command list, use the remainder of the first line, then indent its continuation.
      const space = columns - key.length - 4;
      if (commands && space >= 12) {
        const [first, ...more] = wrap(value, columns - 4, true, space);
        if (first && first.length <= space) return [`  ${key}  ${first}`, ...more.map(line => "    " + line)];
      }
      return [`  ${key}`, ...wrap(value, columns - 4).map(line => "    " + line)];
    });
  }
  // Preserve placeholders at full terminal width too. Redirected help keeps its standard layout.
  const keepArgs = columns < 80 || process.stdout.isTTY === true;
  return rows.flatMap(([k, v]) => wrap(v, columns - 4 - width, keepArgs).map((l, i) => `  ${(i === 0 ? k : "").padEnd(width)}  ${l}`));
}

export function helpText(columns = helpWidth(), terminal = process.stdout.isTTY === true): string {
  const width = Math.max(...HELP_GROUPS.flatMap((g) => g.items.filter(([name]) => !BY_NAME.has(name)).map(([name]) => name.length)));
  const show = (line: string) => helpExample(line, terminal);
  const example = show(FIRST_CHECK);
  const previewHelp = show("rightnow check --dry-run --help");
  const notes = columns >= "  Check:   ".length + example.length ? "           " : "  ";
  return [
    ...wrap("Usage: rightnow [OPTIONS] COMMAND [ARGS]...", columns),
    "",
    ...["RightNow generates kernels for your model and your GPU.", "What wins is yours to keep."].flatMap((said) => wrap(said, columns - 2)).map((l) => `  ${l}`),
    ...wrap(SAME_CLI, columns - 2).map((l) => `  ${l}`),
    ...labelled("  Set up:  ", show("rightnow setup"), columns),
    ...labelled("  Agent:   ", show("rightnow guide"), columns),
    ...labelled("  Today:   ", show("rightnow catalog"), columns),
    ...labelled("  Sign in: ", show("rightnow login"), columns),
    ...labelled("  Check:   ", example, columns),
    ...[
      "Sends your model ID and settings to RightNow. Creates no order.",
    ].flatMap((line) => wrap(line, columns - notes.length).map((l) => notes + l)),
    ...[
      "Then run the line it prints. The workspace owner presses Start in the browser.",
    ].flatMap((line) => wrap(line, columns - 2).map((l) => "  " + l)),
    ...labelled("  Guide:   ", show("rightnow guide --help"), columns),
    ...labelled("  Plan:    ", show("rightnow guide --plan"), columns),
    ...labelled("  Account: ", show("rightnow whoami"), columns),
    ...labelled("  Preview: ", show(LOCAL_CHECK), columns),
    ...wrap("Keep --dry-run to preview offline. Nothing is sent.", columns - notes.length).map(l => notes + l),
    ...HELP_GROUPS.flatMap((g) => ["", `${g.title}:`, ...keyRows(g.items.filter(([name]) => !BY_NAME.has(name)), columns, width, true)]),
    "",
    "More:",
    ...wrap([...BY_NAME].join(", "), columns - 2).map((l) => "  " + l),
    ...labelled("  Help on one: ", "rightnow COMMAND --help", columns),
    ...labelled("  Environment: ", "rightnow help environment", columns),
    "",
    "Options:",
    ...keyRows([JSON_ROW, ["--human", "Text for a person, even in a coding agent's shell."], HELP_ROW], columns),
    // Keep these local entry points visible after a short terminal scrolls.
    ...(terminal ? [
      "", "Start here:",
      ...labelled("  Sign in: ", show("rightnow login"), columns),
      ...labelled("  Agent:   ", show("rightnow guide"), columns),
      ...(previewHelp.length > columns && previewHelp.startsWith("rightnow check ")
        ? ["  Preview: For rightnow check,", "  add " + previewHelp.slice("rightnow check ".length)]
        : labelled("  Preview: ", previewHelp, columns)),
      ...labelled("  Resume:  ", show("rightnow run --help"), columns),
    ] : []),
  ].join("\n");
}

/** `rightnow help environment`: the page that the first screen names for it. */
export function environmentHelp(columns = helpWidth()): Result {
  return { command: "help", data: { environment: Object.fromEntries(ENVIRONMENT) }, text: [
    ...wrap("Usage: rightnow help environment", columns), "",
    ...wrap("What you can set in your shell. Each one is optional.", columns - 2).map((l) => "  " + l), "",
    "Environment:", ...keyRows(ENVIRONMENT, columns)].join("\n") };
}

/** `rightnow kit --help`: Usage, the group's own line, then each command's last word and its one line, in step order. */
export function groupHelp(word: string, columns = helpWidth()): string {
  const group = groupInOrder(word);
  const top = HELP_GROUPS.flatMap((g) => g.items).find(([name]) => name === word)?.[1];
  return [
    ...wrap(`Usage: rightnow ${word} COMMAND [ARGS]...`, columns),
    ...(top ? ["", ...wrap(top, columns - 2).map((l) => `  ${l}`)] : []),
    "",
    "Commands:",
    ...keyRows(group.map((c) => [c.words.slice(1).join(" "), personLine(c)]), columns),
    "",
    ...(word === "profile" ? [
      ...wrap("Set RIGHTNOW_PROFILE to the saved name in the shell where you sign in and follow runs. RIGHTNOW_TOKEN takes precedence. A profile does not change your default sign-in.", columns), "",
      ...wrap("Use a profile with login, whoami, logout, catalog, check, optimize, runs, run and logs. Kit commands and changes to a run require a separate shell with its own confirmed sign-in.", columns), "",
    ] : []),
    ...(word === "setup" ? [...wrap(SAME_CLI, columns), ...codexPreview(columns), ...claudePreview(columns, true)] : []),
    ...labelled("Help on one: ", helpExample(`rightnow ${group[0]!.words.join(" ")} --help`, process.stdout.isTTY === true), columns),
  ].join("\n");
}

/** The page of one command for a person at their own terminal: what it does, the line to type, then what they can choose. */
function ownPage(cmd: HelpSubject, own: OwnPage, columns: number): string {
  const named = own.groups.flatMap(([, flags]) => Object.keys(flags));
  // An agent keeps a generated flag from the line it was given. A person types one too where the page names it.
  const shown = cmd.params.filter((f) => !f.positional && (!f.generated || named.includes(f.name)) && !f.unoffered);
  const key = (name: string, value: string) => `--${name}${value ? ` ${value}` : ""}`;
  const groups = own.groups.map(([title, flags]) => ({ title, rows: Object.entries(flags).filter(([name]) => shown.some((f) => f.name === name)).map(([name, [value, text]]) => [key(name, value), text] as const) }))
    .filter((g) => g.rows.length);
  const rest = shown.filter((f) => !named.includes(f.name)).map((f) => [key(f.name, f.type === "boolean" ? "" : f.type === "number" ? "N" : f.name.toUpperCase().replace(/-/g, "_")), f.description.split(/(?<=\.) (?=[A-Z])/)[0]!] as const);
  if (!groups.length) groups.push({ title: "Options:", rows: [] });
  groups.at(-1)!.rows.push(...rest, HELP_ROW);
  const width = Math.max(...groups.flatMap((g) => g.rows.map(([k]) => k.length)));
  return [...wrap(`Usage: rightnow ${own.usage}`, columns), "",
    ...own.says.flatMap((line) => wrap(line, columns - 2).map((l) => `  ${l}`)), "",
    "Example:", exampleLine(ownLine(...own.example()), columns), "",
    ...groups.flatMap((g, i) => [...(i ? [""] : []), g.title, ...keyRows(g.rows, columns, width)]),
    ...(cmd.params.some((f) => f.generated) ? ["", ...agentOptions(cmd, columns)] : [])].join("\n");
}
/** Where the rest stands that no person types. */
const agentOptions = (cmd: HelpSubject, columns: number): string[] =>
  [...wrap("Every option, for a script or a coding agent:", columns), exampleLine(ownLine(...cmd.words, "--help", "--json"), columns)];

/**
 * `rightnow run --help`: Usage with the argument and the flags it needs, the command's line, then one
 * column of options, each line wrapped under its own column within 80, and the example a person types. The agent's
 * summary and descriptions are in --help --json.
 */
export function commandHelp(cmd: HelpSubject, columns = helpWidth(), options: { mcpMode?: McpMode; selection?: Selection } = {}): string {
  const { selection } = options;
  const mode = cmd.words[0] === "mcp" && options.mcpMode !== "full" && options.mcpMode !== "all" ? options.mcpMode : undefined;
  const mine = personsScreen() && !selection && !mode, page = mine ? PERSON_HELP[cmd.words.join(" ")]?.own : undefined;
  if (page) return ownPage(cmd, page, columns);
  const restricted = mode && mcpHelpSubject(mode);
  const params = selection?.params ?? restricted?.params ?? (cmd.words[0] === "mcp"
    ? cmd.params.filter(f => !RUN_ONLY_PARAMS.some(p => p.name === f.name)) : cmd.params);
  const person = PERSON_HELP[cmd.words.join(" ")] ?? {};
  const own = (selection?.params && cmd.words[0] === "setup" ? undefined : person.flags) ?? {};
  const order = Object.keys(own);
  const rank = (f: Param) => (order.includes(f.name) ? order.indexOf(f.name) : order.length);
  const flags = params.filter((x) => !x.positional && !x.unoffered && !(mine && x.generated)).sort((a, b) => rank(a) - rank(b));
  const pos = params.find((x) => x.positional);
  const value = (f: Param) => own[f.name]?.[0] ?? (f.type === "boolean" ? "" : f.enum?.length === 1 ? f.enum[0]! : f.type === "number" ? "N" : f.name.toUpperCase().replace(/-/g, "_"));
  const key = (f: Param) => `--${f.name}${value(f) ? ` ${value(f)}` : ""}`;
  const json = own.json ? ["--json", own.json[1]] as const : JSON_ROW;
  const describe = (f: Param) => {
    if (restricted || (selection?.params && (cmd.words[0] === "check" || cmd.words[0] === "setup"))) return f.description;
    const text = own[f.name]?.[1] ?? f.description.split(/(?<=\.) (?=[A-Z])/)[0]!;
    // Custom option help already names the choices. A generated label like STATE does not.
    if (!own[f.name] && f.enum && f.enum.length > 1) {
      return text + "\nChoose one of " + f.enum.join(", ") + ".";
    }
    return text;
  };
  const rows: (readonly [string, string])[] = [...flags.map((f) => [key(f), describe(f)] as const),
    ...(selection?.humanOnly ? [] : [json]), HELP_ROW];
  const template = selection ? selection.example : mode === "run-only"
    ? "rightnow mcp --run-only RUN_ID --workspace SLUG --workspace-id WORKSPACE_ID --config --human" : mode
    ? `rightnow mcp --config --${mode} --human`
    : person.example ?? EXAMPLES[cmd.words.join(" ")]?.replace(/ --json$/, "");
  const terminal = process.stdout.isTTY === true;
  // Keep the scoped check copyable as one full line even on a narrow screen.
  const example = template?.startsWith(EXAMPLES["setup agent"]!) ? codexExample(columns, template)
    : template && helpExample(personExample(template, selection), terminal);
  const powerShellNote = "Save the reviewed script as a .ps1 file. Dot-source it for this session only.";
  const usage = selection?.usage ?? (mode === "run-only" ? "Usage: rightnow mcp --run-only RUN_ID --workspace SLUG --workspace-id WORKSPACE_ID [OPTIONS]"
    : mode ? `Usage: rightnow mcp --${mode} [OPTIONS]` : person.usage)
    ?? ["Usage: rightnow", ...cmd.words, "[OPTIONS]", ...(pos ? [person.arg ?? pos.name.toUpperCase()] : []), ...flags.filter((f) => f.required).map(key)].join(" ");
  return [
    ...wrap(usage, columns),
    "",
    ...[...(selection ? selection.note.split("\n") : restricted ? [restricted.summary] : [personLine(cmd), ...(person.more?.split("\n") ?? [])]),
      ...(cmd.words[0] === "setup" || cmd.words[0] === "mcp" ? [SAME_CLI] : [])].flatMap((line) =>
      line === CLAUDE_PLAN_PREVIEW ? [exampleLine(helpExample(line, terminal), columns)] :
      line === installLine ? [exampleLine(line, columns)] : wrap(line, columns - 2).map((l) => `  ${l}`),
    ),
    "",
    ...(cmd.words[0] === "guide" && !selection ? ["Guide steps:", ...keyRows(GUIDE_TOPICS, columns), ""] : []),
    ...(cmd.words[0] === "version" ? [...copyCheck(columns), ""] : []),
    ...(mode === "plan-only" ? [
      ...wrap("Keep --plan-only in the host configuration. Your agent can preview typed settings locally. The host may retain them.", columns),
      ...wrap("For Codex TOML, use rightnow setup", columns),
      exampleLine(codexExample(columns, "rightnow setup agent --target codex --plan-only --human"), columns), "",
    ] : cmd.words[0] === "mcp" && !mode ? [
      ...wrap("If the list is cut off, find a guide topic offline.", columns),
      exampleLine(helpExample("rightnow guide --help --human", terminal), columns),
      "", ...codexPreview(columns),
    ] : []),
    ...(cmd.words[0] === "setup" && !selection ? claudePreview(columns) : []),
    "Options:",
    ...keyRows(rows, columns).map(line => {
      // The ID lookup explicitly needs JSON. Keep the selected path together after wrapping the description.
      const lookup = "rightnow whoami --json";
      if (!terminal || line.trim() !== lookup) return line;
      const selected = line.replace(lookup, () => helpExample(lookup, terminal));
      return selected.length <= columns ? selected : selected.trimStart();
    }),
    ...(cmd.words[0] === "guide" && !selection ? [
      "", "Copy a prompt for a local plan", exampleLine(helpExample("rightnow guide --plan", terminal), columns),
      "", "Read the first step offline", exampleLine(helpExample("rightnow guide --step 1", terminal), columns),
    ] : []),
    ...(cmd.words[0] === "run" && !selection ? ["", ...wrap("Wait up to 60 seconds for one change", columns),
      exampleLine(helpExample("rightnow run --workspace-id ID RUN_ID --wait --timeout 60", terminal), columns)] : []),
    ...(cmd.words[0] === "completion" && !selection ? ["", "Switch it on in the shell that is open:", ...Object.values(SWITCH_ON).map(line => exampleLine(line, columns)),
      ...wrap(SWITCH_KEEP, columns), "", "PowerShell:",
      exampleLine(helpExample("rightnow completion powershell --human", terminal), columns),
      ...wrap(powerShellNote, columns)] : []),
    ...(selection?.shell === "powershell" ? ["", ...wrap(powerShellNote, columns)] : []),
    ...(selection?.shell && selection.shell !== "powershell" ? ["", "Switch it on in the shell that is open:", exampleLine(SWITCH_ON[selection.shell], columns), ...wrap(SWITCH_KEEP, columns)] : []),
    ...(example ? ["", "Example:", exampleLine(example, columns)] : []),
    ...(mine && params.some((x) => x.generated) ? ["", ...agentOptions(cmd, columns)] : []),
  ].join("\n");
}
