import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { listWords } from "./list-words.ts";
import { completionScript, KEEP_ON, POWERSHELL_ON, SHELLS, SWITCH_ON } from "./completion.ts";
import { RUN_ONLY_PARAMS } from "./core/run-only.ts";
import { PROFILE_COMMANDS, withProfileOption } from "./profiles/profiles.ts";
import { DEPLOY_COMMAND, DEPLOY_ID, deployModeHint } from "./kit/deploy.ts";
import { apiBase, DEFAULT_API, installExample, upgradeGuide } from "./api/client.ts";
import { kitKeySet } from "./auth/session.ts";
import { asked, bool, num, only, req, LAST_RUN, SlippedFlag, STATUS_SELECTION_HINT, str, UnknownShort, type Parsed, type ShortForms } from "./core/args.ts";
import { withSlip } from "./core/slip.ts";
import { CliError, usage } from "./core/errors.ts";
import { CLAUDE_PLAN_PREVIEW, commandLine, event, fitHint, fmt, helpExample, isStarter, named as onPath, nextStep, ownLine, selfArgv, personsScreen, selfBin, table, terminalWidth, type Io, type McpMode, type Result } from "./core/output.ts";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE, npmChannel, pypiChannel } from "./core/packages.ts";
import { TARGETS } from "./core/platform-targets.ts";
import { lastErrors } from "./last-errors.ts";
import { FaultLog } from "./fault.ts";
import { programHere, UNINSTALL_COMMAND } from "./leave.ts";
import { VERSION } from "./core/version.ts";
import { GUIDE, GUIDE_STEPS, GUIDE_TOPICS, GUIDE_URL, guideParts, guideStep, LOGIN_DETAILS, MCP_GUIDE, MCP_PAGE, NEVER, PAGE, pathStep, PLAN_PROMPT, SHORT_PROMPT } from "./agent/text.ts";
import { checkGuide, GUIDE_SHA256 } from "./agent/check.ts";
import { DISK_GUIDE } from "./machine/doctor.ts";
import { doctorModel, isModelId } from "./machine/hf.ts";
import { supportReport } from "./machine/report.ts";
import { GPU_TEST_COMMAND } from "./machine/gpu-test.ts";
import { networkHere } from "./core/addresses.ts";
import { readSetup } from "./machine/setup.ts";
import { setupData, setupNext, setupText } from "./machine/setup-text.ts";
import { importFile } from "./trace/import.ts";
import { readWindow, synthesizeWindow } from "./trace/metrics.ts";
import { showTraceEndpoint } from "./trace/endpoint.ts";
import { freshOut, pathArg, pathText, positional, readTraceFile, regularFile, serializeTrace, traceNext, traceNextText, writeOutFile } from "./core/files.ts";
import { withSignInDay } from "./sign-in-day.ts";
import { CHANGELOG, UPGRADE } from "./upgrade.ts";
import { renewal } from "./renew.ts";
import { newerLine, newerVersion, saysNewer } from "./newer.ts";
import { OURS_HELP } from "./place.ts";
import { besideLink, besideWishes, closedOrderFolder, doctorCounts, linkSays, localSignIn, previewParams, readCatalog, REMOTE_COMMANDS, takesFolders, typedOrder, withBrief, withProgram } from "./remote.ts";
import { PLACE_COMMAND } from "./place-line.ts";
import { WHY } from "./prepared.ts";
import { followsPress, watchPress } from "./watch-press.ts";
import { CALL_LOCAL, TARGET_MS_MAX } from "./one-job.ts";
import { RECORD_COMMAND } from "./trace/record.ts";
import { REPLAY_WARNING } from "./bench/request.ts";
import { BENCH_COMMAND, BENCH_OUT, BENCH_REQUEST, BENCH_REQUESTS, BENCH_SECONDS } from "./bench/bench.ts";
import { DETECT_COMMAND } from "./detect/detect.ts";
import { SHAPE_COMMAND } from "./shape/shape.ts";
import { noteBench, noteReplays } from "./brief/asked.ts";
import { briefCommand, SENDING_OPEN } from "./brief/command.ts";
import { severalFirst } from "./several.ts";
import { lookList } from "./look.ts";
import { modelsCommand, modelsDigestFlag, modelsFlag, namesRecord, recordFlag } from "./models/road.ts";
import { dataFits, SHORT_HELP, textFits, type ShortHelp } from "./short-help.ts";
import { foldersOpen, lentHere, offerShown, ownCommand, ownPart, PROGRAM_DOOR, programCommand, programDoor, programOpens } from "./own/road.ts";
export { PROGRAM_DOOR, programDoor };
import { ownLend } from "./lend-here.ts";
import { todayHere, whoHere } from "./today.ts";
import { checkHere, copyAtTerminal, endedHere, forPerson, inProcess, keepOnDisk, orderHere } from "./person-order.ts";
import { prepareCommand } from "./agent-order.ts";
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
  /** Words that the shell's Tab key offers for the value, where `enum` would promise more than one release can: RightNow's own list can hold others. GPU_WORDS stands for the types of the list that was read last. */
  completes?: readonly string[];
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
  /** Still read, so that no printed line breaks, and offered nowhere: no run takes it today, or only our own script asks with it. The help and the shell's completion leave it out, and `--help --json` says what it does. */
  unoffered?: true;
  /** With unoffered: RightNow says only of single models that it takes this one. It stands in no list and no page, not even `--help --json` or the docs. */
  waits?: true;
}

export interface Command {
  words: readonly string[];
  summary: string;
  params: readonly Param[];
  booleans?: readonly string[];
  /** The short forms that people know from other tools, each for a flag that this command has. */
  short?: ShortForms;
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
  /** No account, background requests or fault reporting, including on failure. */
  localOnly?: true;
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

/**
 * Whether a name on PATH is npm's starter of the package that holds this very program: a link into it, and on Windows a script
 * beside the folder of packages. Another package can bring a command of the same name, and its starter checks nothing of ours.
 * npx takes its folder off the PATH again when it ends, so there the name reaches nothing later.
 */
function npmStarter(at: string | null, executable: string): boolean {
  if (at === null || /[\\/]_npx[\\/]/.test(executable)) return false;
  try {
    const real = (path: string) => realpathSync(path).replaceAll("\\", "/");
    // The outermost folder of packages: npm lays the program's own package beside the starter's, or inside of it.
    const program = real(executable), packages = program.slice(0, program.indexOf("/node_modules/") + "/node_modules/".length);
    if (process.platform === "win32") return !/\.exe$/i.test(at) && `${real(dirname(at)).replace(/\/$/, "")}/node_modules/`.toLowerCase() === packages.toLowerCase();
    return [NPM_PLAIN_PACKAGE, NPM_PACKAGE].some(name => real(at).startsWith(`${packages}${name}/`));
  } catch { return false; }
}
/** Local shell diagnostics only. Never launch the other file or expose local paths through MCP. */
export function shellVersion(executable = process.execPath, path_first = Bun.which("rightnow", { PATH: process.env.PATH ?? "" })) {
  const script = selfArgv()[1];
  // Behind npm the program itself lies in node_modules, and only npm's starter holds its signature at every start. Where that
  // starter is what the name reaches, the name is what later calls use, as in every next line.
  const starter = isStarter(selfBin(executable)) && /[\\/]node_modules[\\/]/.test(executable) && npmStarter(path_first, executable);
  return { ...versionData(), executable: starter ? selfBin(executable) : executable, ...(script && { script }), path_first, plain_rightnow: starter || onPath(executable, path_first) };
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
    where ? `Trace written: ${pathText(where)}` : "Trace",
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
/** Doctor opens no address. What this process heard of RightNow's words a moment ago counts, and nobody is asked for more. */
const hearsNobody = async (io: Io): Promise<void> => { const own = ownCommand(); if (own) await own.askOpens(process.env, io.signal, undefined, own.asksNobody()); };
const MODELS = modelsCommand();
const PROGRAM = programCommand();
/** The guide's part for a run on a person's own computer. Its flag is there exactly when the part is. */
const OWN_PART = ownPart();
/** What holds for all of it, then its numbered parts, each word as in the whole: an agent's host cuts a longer answer in the middle. */
const ownPartsOf = (whole: string): [string, string[]] => { const [always = "", ...parts] = whole.split(/^(?=## \d+\. )/m).map(text => text.trimEnd()); return [always, parts]; };
const ownPartLine = (n: number): string => `\`rightnow guide --own --part ${n} --json\``;
const ownFirst = ([always, parts]: ReturnType<typeof ownPartsOf>): string => [always, "", "## The parts", "", "Read the part of your next step to its end before you take that step. Short ones that follow come with it.", "",
  ...parts.map((text, i) => `- ${ownPartLine(i + 1)}: ${/^## (.*)/.exec(text)![1]}`)].join("\n") + "\n";
/** One part, with the ones after it that still fit into one answer: each further call can be a question of the agent's host. */
function ownPartFrom(n: number, parts: readonly string[]): string {
  let end = n;
  const text = (to: number): string => parts.slice(n - 1, to).join("\n\n");
  // Leave room for the reminder, the next line and the wrapper of a 4,096-byte answer.
  while (end < parts.length && Buffer.byteLength(JSON.stringify(text(end + 1))) <= 3_600) end++;
  return ["What stands under Always in `rightnow guide --own --json` holds here too.", "", text(end),
    ...(end < parts.length ? ["", `Next in the guide: ${ownPartLine(end + 1)}`] : [])].join("\n") + "\n";
}
/** A model is named, so the questions at a person's own terminal are about that one. The record of a real call brings its own answers. */
const named = (p: Parsed): boolean => !namesRecord(p.flags);
export const faultLog = new FaultLog(() => [...COMMANDS.map(c => c.words.join(" ")), "help", "mcp"]);
export const COMMANDS: Command[] = [
  {
    words: ["version"],
    sendsOut: false,
    summary: "Print the CLI's version.",
    params: [],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      // --human also explains which copy is installed. Without that word only a newer version named by an earlier answer gets a line.
      const data = { ...(io.json && io.entry === "shell" ? shellVersion() : versionData()), ...newerVersion() };
      const built = data.target, newer = newerLine();
      if (!io.human) return { command: "version", data, text: [`rightnow ${VERSION}`, ...(built ? [`Built for ${built}.`] : []), ...(newer ? [newer] : [])].join("\n") };
      // Only a person in a terminal needs instructions for identifying the selected command.
      const width = terminalWidth(io.tty?.outColumns);
      const guide = !io.json && io.tty?.out
        ? [...copyCheck(width), "", ...upgradeHelp.split("\n").flatMap(line => line === installLine ? [line] : wrap(line, width))].join("\n")
        : upgrade;
      return { command: "version", data, text: `rightnow ${VERSION}\n${guide}` };
    },
  },
  UPGRADE,
  CHANGELOG,
  faultLog.command(),
  {
    words: ["doctor"],
    summary: "Check this computer for a kit. data.setup stays here. It lists accelerators, process limits and volumes. A device can be visible without being usable. On Linux it opens the GPU's device files for reading and closes them, to see whether this user may. No kernel is tried. Only --network probes service addresses. Those probes send no machine details. See GPU use in free_gpus and individual devices in gpu_list. Checks driver, engine, systemd, disk and user. Plain doctor may run the engine and python3 on PATH with --version. A report asks only system programs. In data.checks, result is pass, warn or fail. Review warnings. A failure blocks the kit here. agent_skill warns if the Claude Code skill version or generated instructions differ. tools_entry warns of old Windows agent settings that can leave a window open. bun_env lists startup variable names only. With --for, data.for.verdict is ready or fix_first. Start with data.for.fix_first. no_python means Python 3 is unconfirmed. For no_runtime, ask whether vllm, sglang or the person's Python runs the model. It may need no engine. Install nothing before asking.",
    params: [
      {
        name: "for",
        type: "string",
        description: "Hugging Face ID (org/name), org/name@COMMIT or a commit URL. Check config.json, safetensors, cache and home space, GPUs and engine offline. Try HF_HUB_CACHE, then HF_HOME/hub. Next try XDG_CACHE_HOME/huggingface/hub, then ~/.cache/huggingface/hub. " + DISK_GUIDE,
      },
      { name: "kit-dir", type: "string", description: "With --for, ask before checking free space in an existing absolute local folder." },
      { name: "network", type: "boolean", description: "List blocked addresses. With --for, ask Hugging Face for a model file." },
      { name: "report", type: "boolean", description: "Alone: a text for support, which the person reads first. Sends nothing." },
      { name: "out", type: "string", mcp: false, description: "With --report, write that text to this new file." },
    ],
    booleans: ["report"],
    readOnly: true,
    async run(p, io) {
      only(p, ["for", "kit-dir", "network", "report", ...(io.entry === "shell" ? ["out"] : [])]);
      const report = bool(p, "report"), out = str(p, "out");
      if (report && ["for", "kit-dir", "network"].some(f => p.flags.has(f))) throw usage("--report is a look of its own.", "Leave --for, --kit-dir and --network out.");
      if (!report && out !== undefined) throw usage("--out goes with --report.", "rightnow doctor --report --out FILE");
      if (report) try {
        const file = out === undefined ? null : freshOut(pathArg(out), false);
        // Count the original observations before the local JSON groups devices. No sign-in or model is needed.
        await hearsNobody(io);
        const { machine, setup } = await readSetup({ systemOnly: true });
        const text = supportReport({ ...machine, setup }, { installed: programHere(process.execPath)?.how, target: versionData().target, errors: lastErrors(process.env, COMMANDS.map(c => c.words.join(" "))) });
        if (file !== null) writeOutFile(file, text + "\n", { force: false });
        return { command: "doctor", data: { report: text, written: file !== null, sent: false },
          text: file === null ? text : "The report is written. Nothing was sent.\nRead all of it, then decide who gets it." };
      } catch (e) {
        if (e instanceof CliError && e.code === "exists") throw new CliError("exists", e.message, "refused", "Choose another name.");
        throw e;
      }
      const named = str(p, "for"), target = named === undefined ? undefined : doctorModel(named);
      // The id names a folder in the cache, so it is checked strictly first, and never echoed when it is refused.
      if (target === null) {
        const line = "rightnow doctor --for ORG/NAME";
        const hint = "Replace ORG/NAME with the model ID from its page.\n";
        throw Object.assign(usage("--for takes a Hugging Face model id like org/name.", hint + line + " --json"), {
          person: hint + helpExample(line, process.stderr.isTTY === true),
        });
      }
      if (bool(p, "network")) {
        if (p.flags.has("kit-dir")) throw usage("--network cannot check free space.", "Leave --kit-dir out.");
        const r = await networkHere({ signal: io.signal, target });
        return { command: "doctor", data: { ...r.data, signed_in: localSignIn().signed_in }, text: r.text, ...(!r.open && { exit: "network" as const,
          exitMeans: r.data.cause === "offline" ? r.text.split("\n", 1)[0]! : "This network blocks an address that RightNow needs. data.blocked names it. This command did not fail." }) };
      }
      const dir = str(p, "kit-dir"), model = target?.model;
      if (dir !== undefined && !model) throw usage("Use --kit-dir with --for ORG/NAME.");
      await hearsNobody(io);
      const look = await readSetup({ ...target, kitDir: dir, waits: inWindows => { if (!io.json) io.err(inWindows ? "Waiting for Windows to answer." : "Waiting for the GPU's driver."); } }), { machine, ready, working } = look;
      const lending = ownCommand()?.DOCTOR_LENDING;
      const free = lending && machine.gpu && !machine.own_run && (!machine.own_wall || machine.own_wall.startsWith(lending.wall)) && !working ? machine.gpu.count : null;
      const today = todayHere(whoHere(process.env).who, free);
      const counts = model === undefined ? doctorCounts(machine.gpu, !machine.own_run, machine.gpus) : {};
      const waiting = !machine.gpu && machine.lending && "run_id" in machine.lending ? machine.lending : undefined;
      const next = waiting && lending ? lending.driver : counts.next && counts.hint ? counts.hint : setupNext(look);
      const intro = today.data.sign_in === "none" ? "Not signed in." : today.data.sign_in === "unread" ? "Sign-in not known." : today.text;
      const auto = renewal.showsMode && renewal.status(), renews = auto && fitHint(renewal.manualLine() ?? [`Automatic updates are set to ${auto.mode}.`, auto.reason,
        auto.hold?.reason !== auto.reason && auto.hold?.reason].filter(Boolean).join(" "), 80);
      const data = { ...(waiting && { lending: waiting }), ...machine, ...(io.json && { signed_in: localSignIn().signed_in }), today: today.data, ...(auto && { auto_update: auto }),
        setup: setupData(look, next), ...(ready && { for: ready }) };
      // Keep the run ahead of the machine details, even on a short screen.
      const details = waiting ? { ...look, machine: { ...machine, lending: undefined } } : look;
      return { command: "doctor", data, text: [waiting && fitHint(waiting.says, 80), setupText(details, intro, counts.text, next), renews].filter(Boolean).join("\n"), ...(counts.next && { next: counts.next }) };
    },
  },
  GPU_TEST_COMMAND,
  // A later brief has to know what the server had counted before this asked it anything.
  { ...BENCH_COMMAND, run: (p, io) => BENCH_COMMAND.run(p, io, noteBench, noteReplays) },
  DETECT_COMMAND,
  briefCommand({ read: readServer, speed: measureServer }),
  SHAPE_COMMAND,
  ...(MODELS ? [severalFirst(MODELS.MODELS_COMMAND, io => lookList(apiBase(), io.signal).then(raw => raw && readCatalog(raw)).catch(() => null))] : []),
  {
    words: ["guide"],
    summary: "Read the offline guide. Text shows a prompt, JSON the overview. Use --step N for details, --all for the full step or --part 1 if cut off. Only --check reads the website.",
    params: [
      {
        name: "check",
        type: "boolean",
        description: "Compare the site guide with data.release_sha256 in the signed SHA256SUMS. A mismatch returns error.code guide_differs. Reads one page and sends no machine details.",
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
        description: "Show the full step and rules with --step, or the overview alone.",
      },
      {
        name: "part",
        type: "number",
        numeric: { integer: true, minimum: 1 }, // The selected step determines its last part.
        description: `With --mcp${OWN_PART === null ? "" : " or --own"}, read one part. With --step, read parts 1 (rules) through data.parts in order. Match data.step and data.part. Stop on missing, cut-off or mismatched output. Stop if data.parts or data.guide_sha256 changes. Join data.fragment unchanged. Never act on a partial step.`,
      },
      {
        name: "mcp",
        type: "boolean",
        description: "List MCP guide topics. Add --part N to read one.",
      },
      ...(OWN_PART === null ? [] : [{ name: "own", type: "boolean" as const, description: "A run on your own computer: the whole way, from first look to kit. Alone or with --part N." }]),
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
      if (p.flags.has("part") && bool(p, "all")) throw usage("Choose either --part or --all.", "rightnow guide --step 1 --part 1");
      if (OWN_PART !== null && bool(p, "own")) {
        if (["check", "step", "plan", "all", "mcp"].some(f => p.flags.has(f))) throw usage("Use --own alone or with --part.");
        // The text was made when this program began. What it says of this computer and of another one hangs on RightNow's words, which only this call can ask for.
        await ownCommand()?.askAdvice(process.env, io.signal);
        // A guide answers all the same where nobody waits for that word any more.
        await programDoor()?.programSays(process.env, io.signal).catch(() => null);
        const whole = ownPart() ?? OWN_PART, split = ownPartsOf(whole), parts = split[1].length, part = p.flags.has("part") ? Number(str(p, "part")) : undefined;
        // At a terminal nothing is cut: a person reads the whole way at once.
        if (part === undefined) return { command: "guide", data: { scope: "own", guide: ownFirst(split), prompt: null, parts }, text: whole.trimEnd() };
        if (!Number.isInteger(part) || part < 1 || part > parts) throw usage(`With --own, --part takes a whole number, 1 to ${parts}.`, "rightnow guide --own --json names them.");
        const guide = ownPartFrom(part, split[1]);
        return { command: "guide", data: { scope: "own", guide, prompt: null, part, parts }, text: guide.trimEnd() };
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
        // A host can cut the complete first step. Keep the Never lines ahead of its instructions, as on the overview.
        const never = step === 1 ? { never: NEVER } : {};
        return { command: "guide", data: { ...never, guide: whole, prompt: null, guide_url: GUIDE_URL, guide_sha256: GUIDE_SHA256, step, whole: bool(p, "all") },
          text: whole.trimEnd() + (step === 1 ? "\n\nThese hold for every step:\n\n" + NEVER : "") };
      }
      if (bool(p, "check")) {
        const c = await checkGuide(process.env, io.signal);
        return { command: "guide", data: c, text: `The guide at ${c.guide_url} is this release's guide (sha256 ${c.release_sha256}).` };
      }
      // An agent gets the whole way on one page, with the Never lines beside it. A person gets the prompt to paste.
      if (bool(p, "all") && !io.json) return { command: "guide", data: { guide: PAGE }, text: PAGE.trimEnd() };
      const text = `Paste this into your coding agent:\n\n${SHORT_PROMPT}\n\nFor the topic list, run rightnow guide --help --human.`;
      // With the CLI's own version and path, so that an agent's first call answers what it would run a second one for.
      const { version, executable, script, path_first, plain_rightnow } = shellVersion();
      return { command: "guide", data: { ...(io.json && io.entry === "shell" && { version, executable, ...(script && { script }), path_first, plain_rightnow }), never: NEVER, guide: io.entry === "mcp" ? MCP_PAGE : PAGE, prompt: null, guide_url: GUIDE_URL, guide_sha256: GUIDE_SHA256 }, text };
    },
  },
  {
    words: ["trace", "import"],
    summary: "Make a local trace from JSONL or CSV. Prompts and answers stay out of the trace.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The log file: one request a line (JSONL), or a CSV with a header." },
      { name: "out", type: "string", required: true, description: "Where to write the trace (rightnow-trace.v1 JSON)." },
      { name: "format", type: "string", enum: ["jsonl", "csv"], description: "jsonl (default) or csv." },
      { name: "counts", type: "string", enum: ["engine", "estimated"], description: "Use engine (default) for reported token counts or estimated for other counts." },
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
  withProfileOption(prepareCommand(REMOTE_COMMANDS.find(c => c.words[0] === "check")!, inProcess(find))),
  ...REMOTE_COMMANDS.map(withProfileOption).map(withSignInDay).map(c => c.words.join(" ") === "optimize"
    ? { ...c, run: async (p: Parsed, io: Io) => {
      if (!named(p) || !forPerson(p, io, {})) return followsPress(p) ? watchPress(p, io, { start: c.run, run: inProcess(find) }) : copyAtTerminal(p, io, c.run(p, io), inProcess(find));
      // A terminal order signs in before its check. Ask the public list first for a folder.
      if (p.flags.has("made-from") && foldersOpen() && !await takesFolders(io.signal)) throw closedOrderFolder();
      return orderHere(p, io, { run: inProcess(find), keep: keepOnDisk(), typed: q => { typedOrder(q); const says = linkSays(q); if (says) io.err(says); }, ...(OWN && { lend: ownLend(OWN) }), there: {} });
    } }
    : c.words.join(" ") === "check" ? { ...c, run: besideWishes(async (p: Parsed, io: Io) => { return named(p) && forPerson(p, io, {}) ? besideLink(await checkHere(p, io, { run: inProcess(find), check: c.run, typed: typedOrder }), p) : copyAtTerminal(p, io, c.run(p, io), inProcess(find)); }, false, c.params.map(param => param.name)) }
    : c.words.join(" ") === "run" ? { ...c, run: async (p: Parsed, io: Io) => { const r = await c.run(p, io); return forPerson(p, io, {}) ? endedHere(r) : r; } } : c).map(withBrief).map(saysNewer),
  withProfileOption(PLACE_COMMAND),
  withProfileOption(LOGS_COMMAND),
  ...PROFILE_COMMANDS,
  kitStatusCommand(),
  ...KIT_COMMANDS,
  kitPackCommand(),
  withProfileOption(DEPLOY_COMMAND),
  UPDATE_COMMAND,
  ...(OWN ? [OWN.connectCommand] : []),
  SETUP_AGENT_COMMAND,
  UNINSTALL_COMMAND,
  {
    words: ["completion"],
    sendsOut: false,
    summary: "Print a shell completion script.",
    params: [
      { name: "shell", type: "string", required: true, positional: true, enum: SHELLS, description: "The shell that will read the script." },
      { name: "values-of", type: "string", enum: ["gpu"], unoffered: true, description: "For the script only. Read recently listed GPU types locally. Nothing is sent." },
    ],
    shellOnly: true,
    readOnly: true,
    async run(p) {
      const of = str(p, "values-of");
      if (of !== undefined) {
        only(p, ["values-of"]);
        if (p.words.length > 1 || of !== "gpu") throw usage("--values-of takes gpu, with no shell beside it.");
        const values = listWords(of);
        return { command: "completion", data: { values_of: of, values }, text: values.join(" ") };
      }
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
const CHECK_EXAMPLE = "rightnow check --workspace-id ID ORG/NAME --gpu KIND";
/** What a person types first. Their own terminal shows the workspace and asks. Any other shell gets the full line to run. */
const FIRST_CHECK = "rightnow check ORG/NAME --gpu KIND";
const LOCAL_CHECK = "rightnow check --dry-run ORG/NAME --gpu KIND";

/** Use single-word placeholders so copying an example never redirects shell input or output. */
const EXAMPLES: Record<string, string> = {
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
  prepare: "rightnow prepare ORG/NAME --gpu here --json",
  // Only a check can supply the digest for a later submission.
  optimize: CHECK_EXAMPLE + " --json",
  withdraw: "rightnow withdraw RUN_ID",
  place: "rightnow place --json",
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
  upgrade: "rightnow upgrade",
  changelog: "rightnow changelog --json",
  report: "rightnow report --last",
  "setup agent": "rightnow setup agent --target codex",
  uninstall: "rightnow uninstall --dry-run",
};

export function exampleOf(cmd: Command): string | null {
  return EXAMPLES[cmd.words.join(" ")] ?? (cmd === OWN?.connectCommand ? OWN.CONNECT_HELP.example : null);
}

// Only use fixed templates, never a value from the caller. A returned command
// can carry checks that no generic example can safely reconstruct.
type Selection = { example: string | null; note: string; params?: Command["params"]; usage?: string; shell?: typeof SHELLS[number]; humanOnly?: boolean; /** The flags that chose it, by name, for the line that shows it whole. */ chosen?: string };

// A person needs the script, even in an agent shell. Machine examples add --json separately.
const personExample = (line: string, selection?: Selection) => selection?.shell ? line + " --human" : line;

export function selectedHelp(cmd: Command, head: readonly string[], parsed?: Parsed): Selection | undefined {
  // Which flags made the choice. Their names alone choose the same help again, so no typed value is repeated.
  const chose = new Set<string>(), seen = (name: string, there: boolean): boolean => (there && chose.add(name), there);
  // A duplicate flag can interrupt parsing. Keep the same safeguards on the usage error.
  const selection = selectHelp(cmd, parsed,
    name => seen(name, parsed ? parsed.flags.has(name) : head.some(a => a === "--" + name || a.startsWith("--" + name + "="))),
    name => seen(name, asked(head, name)));
  if (!selection) return undefined;
  const target = parsed?.flags.get("target");
  if (target === "claude" || target === "codex") chose.add("target");
  return { ...selection, chosen: [...chose].map(name => ` --${name}${name === "target" && (target === "claude" || target === "codex") ? " " + target : ""}`).join("") };
}

function selectHelp(cmd: Command, parsed: Parsed | undefined, has: (name: string) => boolean, on: (name: string) => boolean): Selection | undefined {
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
        usage: "Usage: rightnow check --dry-run [OPTIONS] ORG/NAME --gpu KIND",
        note: "Each typed preview starts fresh. No draft is saved. Nothing is sent. " +
          "Keep --dry-run and edit the full command. " +
          "The body can include defaults and omits workspace options. Workspace, fit and cost stay unchecked. " +
          "Production on your own GPUs is the default. Use --personal for personal use." };
      break;
    case "guide":
      if (on("plan")) return { example: "rightnow guide --plan", params: cmd.params.filter(p => p.name === "plan"),
        usage: "Usage: rightnow guide --plan",
        note: "Print a planning prompt. This reads no project files and contacts no service." };
      break;
    case "run": {
      if (has("resume") || has("save-resume") || has("agent-config")) {
        const resume = has("resume") || has("agent-config");
        const names = resume ? ["resume", "watch", "open", "agent-config"] :
          ["id", "save-resume", "workspace", "workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings"];
        return {
          example: null, humanOnly: true,
          usage: resume ? "Usage: rightnow run --resume NAME [--watch] [--open] or rightnow run --resume NAME --agent-config"
            : "Usage: rightnow run RUN_ID [--workspace SLUG] --workspace-id ID --save-resume NAME",
          note: resume ? "RightNow checks the workspace and original settings again. This only reads the run."
            : "Choose a local name with up to 32 lowercase letters, digits or dashes. Existing names stay unchanged.",
          params: cmd.params.filter(p => names.includes(p.name)),
        };
      }
      // A duplicated selector can prevent parsing. An explicit false or 0
      // must not turn an ordinary checked read into a status-only read.
      const statusOnly = on("status-only");
      if (["run-page-sha256", "run-model-sha256", "run-settings", "revision"].some(has)) {
        if (!statusOnly && has("workspace-id")) {
          return original("Keep the original run ID, --workspace-id, workspace slug and all returned checks.");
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
        // Keep the correction offline.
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
        return { example: "rightnow setup --target claude --dry-run", note: "Preview Claude Code setup. This skips the sign-in check. No settings change.",
          params: cmd.params.filter(p => p.name !== "plan-only" && p.name !== "show") };
      }
      break;
    }
  }
}

/** What an example may take over from the typed line: these say what is ordered, and none belongs to one checked answer. */
const TYPED_AGAIN: ReadonlySet<string> = new Set(["gpu", "count", "target-ms", "at-load", "preference"]);
/**
 * The typed line with its missing part, so that the example runs as it stands. A person is shown this computer's own GPU
 * where they named none. A script gets KIND there, and the answer names the list of kinds. Null: the command's own example
 * is the better one.
 */
function filledLine(cmd: Command, typed: Parsed | undefined, person: boolean): string[] | null {
  const name = cmd.words.join(" "), typedFlags = [...(typed?.flags ?? [])].filter(([k]) => k !== "json" && k !== "human");
  if (!typed || typed.rest.length || typed.words.length > cmd.words.length + 1) return null;
  if (name === "run" || name === "logs") {
    // A kit key lists no runs, so there is no newest one for it. A script that lost its ID is never led to the newest run:
    // somebody else in the workspace may have started that one.
    if (!person || typed.words.length > 1 || typedFlags.length || kitKeySet(process.env)) return null;
    return [name, LAST_RUN, name === "logs" ? "--follow" : "--watch"];
  }
  if (name !== "check" && name !== "optimize") return null;
  if (typedFlags.some(([k, v]) => !TYPED_AGAIN.has(k) || v === true || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/.test(v))) return null;
  const model = typed.words[1], gpu = str(typed, "gpu") ?? (person ? "here" : "KIND");
  if (model !== undefined && !isModelId(model)) return null;
  // Only a check is free of an order, so that is what a script is shown.
  return [person ? name : "check", model ?? "ORG/NAME", "--gpu", gpu, ...(gpu === "here" || gpu.includes(":") || (person && (str(typed, "count") ?? "1") === "1") ? [] : ["--count", str(typed, "count") ?? "1"]),
    ...typedFlags.flatMap(([k, v]) => k === "gpu" || k === "count" ? [] : [`--${k}`, v as string]), ...(person ? [] : ["--dry-run"])];
}

/**
 * The guide reads one thing at a time, and a part belongs to a step or to --mcp.
 * A mended line with anything else beside it would stop again, so its own way to read it stands there.
 */
const guideTakes = (flags: string[]): boolean => {
  const of = flags.filter(f => f !== "json" && f !== "human"), part = of.includes("part");
  return of.length === (part ? 2 : 1) && (!part || of.includes("step") || of.includes("mcp"));
};

/**
 * A usage error with no hint of its own (a missing or extra argument) names this command's own line, never the generic
 * "rightnow <command> --help": `Like this: rightnow run --workspace-id ID RUN_ID --wait --until done --json. All its flags: rightnow run --help.`
 */
export function withUsage(e: CliError, cmd: Command, selection?: Selection, typed?: Parsed): CliError {
  if (e instanceof SlippedFlag && !(cmd.words[0] === "guide" && !guideTakes([e.meant, ...typed?.flags.keys() ?? []].filter(f => f !== e.typed)))) return withSlip(e, cmd, typed);
  if (e.code !== "usage" || e.message === CALL_LOCAL || (cmd.words[0] === "bench" && typed?.flags.has("request"))) return e;
  if (e instanceof UnknownShort) {
    const own = cmd.params.filter(x => !x.positional && !x.generated && !x.unoffered).map(x => `--${x.name}`);
    return withUsage(usage(e.message, own.length ? `Flags of this command: ${[...own, "--json"].join(", ")}.` : "This command takes no flags but --json."), cmd, selection, typed);
  }
  // A generic example would replace the selected GPU and can turn a watch into a new preparation.
  if (cmd.words[0] === "prepare" && !e.hint) return usage(e.message, "Keep the same model and settings. See rightnow prepare --help.");
  // A person reads the line of the very command they typed, with the model or the run they gave already in it.
  const page = personsScreen() ? PERSON_HELP[cmd.words.join(" ")]?.own : undefined;
  if (page && !e.hint && (e as CliError & { person?: string }).person === undefined) {
    const given = typed?.words[cmd.words.length], filled = filledLine(cmd, typed, true), here = !!filled && filled.includes("here") && !typed!.flags.has("gpu");
    return Object.assign(e, { person: [here ? "With this computer's own GPU:" : "Like this:",
      ownLine(...(filled ?? page.example(given && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(given) ? given : undefined))),
      ...(here ? ["Every other GPU type:", ownLine("catalog")] : []), "All its options:", ownLine("help", ...cmd.words, "--all")].join("\n") });
  }
  if (selection && (!e.hint || e instanceof SlippedFlag || e.hint.startsWith("Flags of this command: "))) {
    if (!selection.example) return usage(e.message, selection.note);
    if (cmd.words[0] === "run") return usage(e.message, STATUS_SELECTION_HINT);
    const line = selection.example;
    return Object.assign(usage(e.message, line + " --json"), { person: helpExample(personExample(line, selection), process.stderr.isTTY === true) });
  }
  // A misspelled flag should keep its list of choices and offer the same short local read.
  if (cmd.words[0] === "guide" && (!e.hint || e instanceof SlippedFlag || e.hint.startsWith("Flags of this command: "))) {
    const hint = (json: boolean) => {
      const line = (example: string) => json ? example + " --json" : helpExample(example, process.stderr.isTTY === true);
      return [
        ...(e.hint ? [json || e instanceof SlippedFlag ? e.hint : "Flags: " + cmd.params.filter(p => !p.waits).map(p => "--" + p.name).join(", ")] : []),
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
  const filled = filledLine(cmd, typed, false);
  const example = cmd.ends === true ? null : filled ? `rightnow ${filled.join(" ")} --json` : cmd.words[0] === "check" ? FIRST_CHECK + " --dry-run --json" : exampleOf(cmd);
  const hint = `${example ? `Like this: ${example}. ` : ""}All its flags: ${words} --help.`;
  return new CliError(e.code, e.message, e.exit, hint, { next: e.next, data: e.data, human: e.human });
}

/** The commands under a first word that is not a command itself (`kit`, `trace`). */
export function groupOf(word: string): Command[] {
  return COMMANDS.filter((c) => c.words.length > 1 && c.words[0] === word);
}

/** One command whole, for `rightnow help COMMAND --all --json`: its words, summary, params and example. */
export function helpEntry(c: Command, selection?: Selection) {
  return {
    words: [...c.words],
    summary: selection?.note ?? c.summary,
    params: (selection?.params ?? c.params).filter(p => !p.waits).map((p) => ({ name: p.name, type: p.type, required: p.required === true, positional: p.positional === true, enum: p.enum ? [...p.enum] : null, description: p.description })),
    example: selection ? selection.example && selection.example + " --json" : exampleOf(c),
    ...(c.short && !selection ? { short: Object.fromEntries(Object.entries(c.short).map(([letter, flag]) => [`-${letter}`, `--${flag}`])) } : {}),
  };
}

/** The same command in the list of all of them: what it does, the names it takes, an example. Its own help holds the rest, and with it the flags that are offered nowhere. */
export const briefEntry = (c: Command) => ({
  words: [...c.words],
  // The index uses the same compact description as --help. Command help retains its full safety guidance.
  summary: personLine(c),
  params: c.params.filter(p => !p.unoffered).map(p => ({ name: p.name, required: p.required === true, ...(p.enum ? { enum: [...p.enum] } : {}) })),
  example: exampleOf(c),
});

export const MCP_SUMMARY = "Serve CLI tools over MCP (stdio). The default list covers checks through kits. Use --all for all tools. Both include guide steps and prompts for plans, runs and saved kit results.";
/** `rightnow mcp --config`, in help and the catalog. */
export const MCP_CONFIG = "Print the host entry and exit without starting a server. It uses this CLI's full path, or rightnow for npm (via cmd on Windows). With --human, read mcpServers at the top level. For --json or automatic JSON, read data.mcpServers. Codex config.toml needs TOML. Never paste JSON there.";
/** What the longer list adds, in help and the catalog. */
const MCP_ALL = "List all tools, including logs, kit steps and traces. By default, only read-only calls work for unlisted tools.";
const MCP_VERSION_ONLY = "Offer only rightnow_version. Use it to check the connection without signing in.";
const MCP_READ_ONLY = "Use the current sign-in to read runs and kits. No sign-in, orders, downloads, measurements, starts or changes.";
const MCP_RUN_ONLY = "Offer only rightnow_version and rightnow_run_status. Each status call uses your sign-in to read one run. Use --workspace and --workspace-id from the original sign-in. The host can see these IDs.";
const MCP_PLAN_ONLY = "Offer only rightnow_version and rightnow_check_preview. No sign-in, file or GPU lookup. In Codex, keep --plan-only in args and only these tools in enabled_tools.";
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
 * setup) as one entry whose own --help lists its members. The long sentences stay in
 * `--help --json`, the MCP tools and the catalog, where an agent reads them. Every command's first word is in exactly
 * one group (tests/cli.test.ts checks it). The environment has a page of its own (environmentHelp).
 */
export const HELP_GROUPS: readonly { title: string; items: (readonly [string, string])[] }[] = [
  { title: "Commands", items: [
    ["prepare", "Prepare Start without ordering or paying."],
    ["check", "Check if a run can start and see At most."],
    ["optimize", "Prepare a run for your model and GPU."],
    ["catalog", "List available GPUs, counts, loads and goals."],
  ] },
  { title: "Runs", items: [
    ["runs", "List your runs."],
    ["run", "Show a run. Follow with --watch."],
    ["logs", "Show run events. Stream with --follow."],
    ["withdraw", "Withdraw an unpaid run."],
    ["place", "Check availability for your own GPUs."],
    ["stop", "Show where you can stop a run."],
    ...(OWN ? [["connect", OWN.CONNECT_HELP.line] as const] : []),
  ] },
  { title: "Kits", items: [
    ["deploy", "Prepare a kit to serve here."],
    ["kit", "Pull, check, warm, verify, serve or roll back a kit."],
    ["update", "Update a run's kit."],
  ] },
  { title: "Measure", items: [
    ["doctor", "Check this computer's GPUs, driver and engine."],
    ["gpu-test", "Test small kernels on this chip."],
    ["detect", "Identify the running engine and model."],
    ["brief", "Save your server's measurements."],
    ["shape", "Describe a private model locally."],
    ...(MODELS ? [["models", MODELS.MODELS_HELP.line] as const] : []),
    ["bench", "Measure your engine's current speed."],
    ["trace", "Make and check a trace of your traffic."],
  ] },
  { title: "Configuration", items: [
    ["setup", "Set up coding agents on this computer, and sign in."],
    ["uninstall", "Remove local RightNow files."],
    ["login", "Sign in by browser or device code."],
    ["whoami", "Show your current workspace."],
    ["logout", "Sign out and ask RightNow to end the session."],
    ["profile", "Keep separate workspace sign-ins on this machine."],
    ["guide", "Print the prompt to paste into a coding agent."],
    ["completion", "Print a shell completion script."],
    ["mcp", "Serve CLI tools over MCP."],
    ["version", "Print the CLI's version."],
    ["upgrade", "Update the RightNow CLI."],
    ["changelog", CHANGELOG.summary],
    ["report", "Read the last local CLI fault report."],
  ] },
];
/**
 * WHERE THE TABLE, THE HELP AND THE SETTINGS NAME THE ROAD OF A PERSON'S OWN PROGRAM. Without RightNow's word for it (own/ship.ts PROGRAM_DOOR) none of them does.
 * main.ts calls it before it reads a line about that road and before it serves tools. Nothing else does, so a server keeps the tools that it listed.
 */
export function programPlaces(show: boolean): void {
  if (!PROGRAM || !OWN || PROGRAM_DOOR.shown === show && COMMANDS.includes(PROGRAM.PROGRAM_COMMAND) === show) return;
  PROGRAM_DOOR.shown = show;
  put(COMMANDS, c => c === PROGRAM.PROGRAM_COMMAND, c => c.words[0] === "guide", show && PROGRAM.PROGRAM_COMMAND);
  put(HELP_GROUPS.find(g => g.title === "Measure")!.items, ([name]) => name === "program", ([name]) => name === "bench", show && ["program", PROGRAM.LINE]);
  if (show) EXAMPLES.program = PROGRAM.EXAMPLE; else delete EXAMPLES.program;
  for (const check of [COMMANDS, REMOTE_COMMANDS].map(all => all.find(c => c.words.join(" ") === "check")!)) {
    check.params = withProgram(check.params, show);
    check.booleans = [...check.booleans!.filter(name => name !== "round-ends"), ...(show ? ["round-ends"] : [])];
  }
  OWN.connectShows();
}
/** One entry into a list before another one, or out of it. */
function put<T>(list: T[], is: (one: T) => boolean, before: (one: T) => boolean, entry: T | false): void {
  const at = list.findIndex(is);
  if (at >= 0) list.splice(at, 1);
  if (entry !== false) list.splice(list.findIndex(before), 0, entry);
}
programPlaces(programOpens());
/** What may stand for RUN_ID: in the commands that read, and in those that end a run or fetch its kit. */
const RUN_SAID = "RUN_ID can be an ID's first eight characters, or last for the newest run.";
const RUN_SAID_ACTS = "RUN_ID can be an ID's first eight characters, or last for the newest run.\nOnly a person at their own terminal can use last here.";
/** The first screen uses the same lines as the complete list. */
const FIRST_GROUPS = [
  { title: "Order", lines: ["prepare", "check", "optimize", "catalog", "connect"] },
  { title: "Your runs", lines: ["runs", "run", "logs", "stop", "withdraw"] },
  { title: "Your kit", lines: ["kit", "deploy", "update"] },
  { title: "This computer", lines: ["doctor", "bench"] },
  { title: "You and your agent", lines: ["login", "whoami", "setup", "guide"] },
];
/** `rightnow help environment`: what a person can set in the shell. */
const ENVIRONMENT = [
  ["NO_COLOR=1", "No colour."],
  ["RIGHTNOW_QUIET=1", "No motion or colour, like --quiet."],
  ["RIGHTNOW_NO_BROWSER=1", "Use a device code for sign-in."],
  ...(renewal.enabled ? [["RIGHTNOW_NO_AUTO_UPDATE=1", "Pause automatic CLI updates."] as const] : []),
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
  /** Longer instructions follow the options. Each section starts at the named flag. */
  details?: string;
  sections?: Readonly<Record<string, string>>;
  arg?: string;
  flags?: Readonly<Record<string, readonly [string, string]>>;
  /** What a person types, when it is not the agent's example without --json. */
  example?: string;
  /** A second example for the first page. Never added to a selected operation. */
  also?: string;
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
const SHARE_KIT_FLAG = ["", "Ask before letting other local users or containers read the kit. Only the owner can verify or serve it."] as const;
const SIZE_FLAG = ["SIZES", "The sizes your code sends, such as length:512 or\nrows:8-high:480-wide:640 for pictures.\nrows counts inputs per call. high and wide are pixels before image processing.\nSeveral need their share in percent, such as length:512@80."] as const;
const ORDER_FLAGS = {
  ours: ["", OURS_HELP],
  ...modelsFlag(), ...recordFlag(),
  "from-brief": ["FILE", "Preview missing settings from a local brief. Typed settings win."],
  ...(SENDING_OPEN && { brief: ["SENT", "Your server's numbers, as rightnow brief --send named them."] as [string, string] }),
  revision: ["COMMIT", "Use the full Hugging Face commit you chose.\nGive 40 lowercase hexadecimal characters."],
  gpu: ["KIND", "GPU type, or here for this machine's. Up to four, by commas.\n--gpu here reads this machine's GPU type and count.\nFor an unlisted GPU a check also sends maker, name, type, memory,\nfree memory and free disk."],
  count: ["N", "One GPU by default. With here, read the local count.\nFor several types use --count, or KIND:N for each."],
  "target-ms": ["MS", `With --at-load, target ms per token after the first (0.1 to ${TARGET_MS_MAX}).\nA stop rule, never a promise.`],
  "at-load": ["N", "Concurrent requests for --target-ms. See rightnow catalog for limits."],
  preference: ["WORD", "Choose a preference from rightnow catalog. Default speed_per_user."],
  "usual-load": ["N", "Usual concurrent requests without a target. For the Start page alone."],
  focus: ["GOALS", "Up to five goals in priority order, such as whole_answer,at_once:32."],
  sizes: SIZE_FLAG,
  answers: ["RULE", "If offered, how strictly the answers are held to the original's: identical, as_accurate or written."],
  "yours-today": ["FILE", "Send only a rightnow-bench.v1 file as Yours today.\nInclude --today-engine and --today-engine-version.\nNever called stock and never used for a price."],
  "today-gpu": ["KIND:N", "The GPUs of --yours-today (default: first --gpu)."],
  "today-engine": ["NAME", "The engine of --yours-today, as rightnow detect reads it."],
  "today-engine-version": ["V", "That engine's version, as rightnow detect reads it."],
  workspace: WORKSPACE_FLAG,
} as const;
const AS_ROOT_FLAG = ["", "In a root shell, run the kit's own programs as root.\nWithout it they run as an ordinary user."] as const;
const KIT_RUN_FLAGS = { model: MODEL_DIR_FLAG, run: ["", "Run here even with no terminal, as a process manager does."] } as const;
const MANIFEST_SCOPE = "For a kit that starts an engine other pods can reach.";
const KIT_FOLDER_HELP = "Keep the exact kit folder returned (kit_dir in JSON). Use the same model folder for verification and serving.\n" +
  "For downloads, keep the same workspace and run ID. A kit key stays separate.";
const KIT_START_HELP = "The example previews the command.\n" +
  "Keep the exact kit and model folders. An update to a kit home can select a different kit.\n" +
  "For a service, use the returned RightNow command. It checks the kit on restart.\n" +
  "To start, use your own Linux terminal outside the agent.\n" +
  "There, replace --json with --run. Ctrl-C stops it.";
const KIT_ASK_HELP = "After --, use --port N for the kit's server.\n" +
  "For text or chat requests, you can also use\n" +
  "--best-word to choose the likeliest word unless the request overrides it,\n" +
  "--name NAME for a model alias, or\n" +
  "--page https://a.site to allow requests from that page.";

const ONE_WORKSPACE = ["SLUG", "Only in this workspace, by its slug."] as const;
/** What a person can ask of a run, for check and optimize alike. */
const OWN_ORDER = {
  ours: ["", OURS_HELP],
  "from-brief": ["FILE", "Use missing settings from a local brief. Typed settings win."],
  ...(SENDING_OPEN && { brief: ["SENT", "Your server's numbers, as rightnow brief --send named them."] as [string, string] }),
  "target-ms": ["MS", "With --at-load, target ms per token after the first. No promise."],
  "at-load": ["N", "How many requests at once the target is for."],
  "usual-load": ["N", "Usual concurrent requests without a target. For the Start page alone."],
  focus: ["GOALS", "Goals in priority order, such as whole_answer,at_once:32."],
  sizes: SIZE_FLAG,
  answers: ["RULE", "How close the answers stay to the original's: identical, as_accurate or written."],
  preference: ["WORD", "What to make faster first. rightnow catalog lists the words."],
} as const;
const OWN_ORDER_MORE = [
  ["Your numbers today:", {
    "yours-today": ["FILE", "Send only rightnow-bench.v1 as Yours today. Include the engine and version. Never used for pricing."],
    "today-gpu": ["KIND:N", "The GPUs it was measured on."],
    "today-engine": ["NAME", "The engine it was measured on."],
    "today-engine-version": ["V", "That engine's version."],
  }],
  ["More:", {
    revision: ["COMMIT", "Full Hugging Face commit, 40 lowercase hexadecimal characters."],
    workspace: ONE_WORKSPACE,
  }],
] as const;

/** Nothing here writes a shell's file. */
const KEEP_HEAD = "To keep it for every new window, type this once:";
const KEEP_EACH = "To keep it for every new window, type the line of your shell once:";
const KEEP_NOTE: Readonly<Record<string, string>> = { bash: "On a Mac, bash reads ~/.bash_profile instead.", zsh: "In zsh, load it after compinit." };
const POWERSHELL_FIRST = "PowerShell saves the script first, then reads it:";
const PERSON_HELP: Readonly<Record<string, PersonHelp>> = {
  report: { example: "rightnow report --last", also: "rightnow report --last --json", more: "Only CLI faults are recorded. Up to 20 reports stay here for 30 days." },
  ...(OWN ? { connect: { ...OWN.CONNECT_HELP, also: `rightnow ${OWN.connectCommand.words.join(" ")} --show` } } : {}),
  completion: {
    also: "rightnow completion powershell --human",
    more: "Choose bash, zsh, fish or powershell. No files or settings change.\nUse --human to print the script in a pipe or a coding agent's shell. Review it before loading it.",
  },
  changelog: { also: "rightnow changelog --since 2.6.30", flags: { since: ["VERSION", "Show changes after this version."] } },
  upgrade: {
    also: "rightnow upgrade --json",
    more: "rightnow update is for a kit. Only a person at their own terminal can run the installer here. Anywhere else this only prints the line.",
    example: "rightnow upgrade",
  },
  version: {
    also: "rightnow --version",
    more: "rightnow --version prints just the version. The example includes upgrade steps. The update command changes a kit.",
    example: "rightnow version --human",
  },
  doctor: {
    also: "rightnow doctor --for ORG/NAME",
    more: "Checks stay local unless you use --network. Plain doctor may run the engine and python3 on PATH with --version.",
    flags: {
      for: ["MODEL", "Check org/name, org/name@COMMIT or a commit URL."],
      "kit-dir": ["DIR", "With --for, ask before checking free space. Use an existing absolute local folder."],
      network: ["", "List blocked addresses. With --for, ask Hugging Face for a file. Sends no machine details."],
      report: ["", "Use alone for one text to read and then give to support. Sends nothing."],
      out: ["FILE", "With --report, write the text to this new file."],
    },
  },
  uninstall: {
    also: "rightnow uninstall --dry-run",
    more: "Shows the whole list first and asks once. Enter is a no.\nKits stay, so what uses them keeps working. A paid run is never ended.",
    example: "rightnow uninstall",
    flags: {
      kits: ["", "Take the pulled kits away too, also those in this folder. One in use stays."],
      "dry-run": ["", "Show the list. Take nothing away."],
    },
  },
  "gpu-test": {
    also: "rightnow gpu-test",
    more: "Build and run one small kernel per available GPU language. Check every answer.\n" +
      "No model speed claim. Sends and installs nothing.\n" +
      "Ctrl-C stops the test. Other GPU programs keep running.",
    example: "rightnow gpu-test --dry-run",
    flags: {
      "dry-run": ["", "Show commands and current GPU use. Start nothing."],
      only: ["NAME,NAME", "Test only these languages, such as cuda,opencl."],
    },
  },
  bench: {
    also: "rightnow bench --url http://127.0.0.1:8000 --request FILE",
    sections: { loads: "Load", "api-key-env": "Access and output" },
    usage: "Usage: rightnow bench [OPTIONS] --url URL (--model NAME | --request FILE)",
    line: "Use --model for /v1/completions and --request for all other servers.",
    more: "Ask first. With --request, type yes at the prompt. For JSON or no terminal input, the first call asks and sends nothing.\n" + REPLAY_WARNING +
      "\nTime the first byte and the whole answer. Keep these numbers here.\nNever called stock and never used for a price.\nCtrl-C preserves saved results. Sent requests may finish.",
    flags: {
      url: ["URL", "Engine address, such as http://127.0.0.1:8000."],
      model: ["NAME", "Served name for synthetic requests to /v1/completions. Omit with --request."],
      request: ["FILE", BENCH_REQUEST],
      agreed: ["CODE", "The code that came with the question. Send it with the same call, only after a yes."],
      loads: ["N,N", "Requests at once, comma separated (default 1,8,32)."],
      "input-tokens": ["N", "Words of input per request (default 512)."],
      "output-tokens": ["N", "Output tokens to ask per request (default 256)."],
      requests: ["N", BENCH_REQUESTS],
      seconds: ["SECONDS", BENCH_SECONDS],
      "api-key-env": ["NAME", "Variable holding the key. Sends its value only to --url."],
      out: ["FILE", BENCH_OUT],
      force: ["", "Replace --out if it exists."],
    },
  },
  detect: {
    also: "rightnow detect --url http://127.0.0.1:8080 --json",
    more: "Queries the engine. Sends nothing to RightNow.",
    flags: { url: ["URL", "The engine to read, such as http://127.0.0.1:8000."], "api-key-env": ["NAME", "Variable holding the key. Sends its value only to --url."] },
  },
  brief: {
    also: "rightnow brief --url http://127.0.0.1:8000 --dry-run",
    sections: { bench: "Measurement", out: "Files and sharing" },
    more: "Read server counts into a local file. " +
      "No prompt, answer, address or name is in it. " + (SENDING_OPEN ? "Nothing is sent without --send." : "Use --from-brief FILE with check or optimize. Nothing is sent."),
    example: "rightnow brief --url http://127.0.0.1:8000",
    flags: {
      model: ["ORG/NAME", "Identify the model for --from-brief. Only a digest is saved."],
      gpu: ["KIND", "GPU type for the preview line."],
      count: ["N", "GPU count for the preview line."],
      url: ["URL", "Server address, such as http://127.0.0.1:8000."],
      say: ["FACTS", "What you know yourself, such as traffic.open_peak=3."],
      bench: ["", "Measure speed too. This loads your server. Requires --most-open."],
      "most-open": ["N", "With --bench: the most requests at once."],
      minutes: ["N", "With --bench: the most minutes, 1 to 7."],
      "api-key-env": ["NAME", "Variable holding the key. Sends its value only to --url."],
      out: ["FILE", "Add to this file. Existing entries stay. Default rightnow-brief.json."],
      "dry-run": ["", "Print what it would ask you and what it opens. Reads nothing."],
      send: ["FILE", SENDING_OPEN ? "Send this file to RightNow, as you read it. Needs --sha256." : "Not open. It only says so and sends nothing."],
      sha256: ["SHA256", "With --send: the digest printed with the file."],
      ...(SENDING_OPEN ? { workspace: ["SLUG", "The workspace that the numbers are for."] as [string, string],
        "workspace-id": ["ID", "Its ID. Without it nobody is asked about sending.\nBoth stand in rightnow whoami --json."] as [string, string] } : {}),
    },
  },
  shape: {
    also: "rightnow shape --base ORG/NAME",
    more: "With no flags, answer the first question. Nothing is sent.",
    flags: { base: ["ORG/NAME", "Public base model. Reads no files."], "no-base": ["", "Your model has no public base."],
      model: ["FOLDER", "Your model's folder, with --no-base."], out: ["FILE", "The new file to write. Default: rightnow-shape.json."] },
  },
  ...(MODELS ? { models: { ...MODELS.MODELS_HELP, also: `rightnow ${MODELS.MODELS_COMMAND.words.join(" ")} --json` } } : {}),
  guide: {
    also: "rightnow guide --step 1",
    more: "Read one step offline with --step N. If cut off, add --part 1.\n" + MODEL_CHECK_STEPS,
    flags: {
      plan: ["", "Print a short prompt for planning only. No project reads or service calls."],
      check: ["", "Compare the local guide with the guide on RightNow's site."],
      all: ["", "Show the overview, or the full step and rules with --step."],
      mcp: ["", "The guide for the MCP tools. Add --part N for one part."],
      step: ["N", "Read one step. The last includes the report."],
      part: ["N", "Read a step in order from 1 before acting, or pick an MCP topic."],
    },
    example: "rightnow guide",
  },
  "trace import": {
    also: "rightnow trace import requests.csv --format csv --out trace.json",
    line: "Make a trace from your request log (JSONL or CSV).",
    more: "No prompts or answers are copied. Skips failures, HTTP errors, cancellations, timeouts and incomplete replies. Missing stream flags default to 1. Missing or invalid cache counts default to 0. Review rows before sharing.",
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
    also: EXAMPLES["trace metrics"],
    line: "Generate a synthetic trace from two reads of vLLM /metrics.",
    more: "Arrival times and token lengths come from totals. For real requests, use trace import or trace record. Ctrl-C keeps the previous file.",
    example: "rightnow trace metrics --url http://127.0.0.1:8000/metrics --out trace.json",
    flags: {
      url: ["URL", "The engine's page, such as http://127.0.0.1:8000/metrics."],
      seconds: ["SECONDS", "How long to watch, 30 to 86400 (default 600)."],
      out: ["FILE", "Where to write the trace."],
      force: ["", "Replace --out if it exists."],
    },
  },
  "trace record": {
    also: EXAMPLES["trace record"],
    line: "Record traffic through a local proxy.",
    more: "Confirm the upstream first. It receives real requests and headers. The file excludes prompts and answers. Missing stream flags default to 0.",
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
    also: "rightnow trace check trace.json --json",
    line: "Check a trace against rightnow-trace.v1.",
    more: "Rate averages saved rows over file duration. Stream flags describe requests. They cannot confirm streamed replies.",
    arg: "TRACE_FILE",
  },
  "trace show": {
    also: "rightnow trace show trace.json --rows 0",
    line: "Preview the trace fields and request rows.",
    more: "Nothing is sent. The row limit only changes the preview.",
    arg: "TRACE_FILE",
    flags: { rows: ["N", "Show the first N rows (default 10). Use 0 for just the fields and column names."] },
  },
  login: {
    also: "rightnow login --device",
    more: "The workspace owner presses Authorize. Without a browser, they enter the code on the page, press Continue, then Authorize.\n" + LOGIN_DETAILS,
    flags: {
      wait: ["SECONDS", "Wait 0 to 900 s for the owner to press Authorize.\nThe default is 600 s at your terminal, else 90 s.\nUse 0 to return immediately.\nA new browser page allows up to 600 s."],
      label: ["NAME", "New sign-ins send this label."],
      new: ["", "Start a new sign-in even when signed in."],
      request: ["", "For a terminal withdrawal.\nThis access can expire sooner than your sign-in.\nOrdinary sign-in covers the catalog, checks and status.\nA person orders on the Start page. Signing in never pays."],
      device: ["", "Show a code to authorize instead of the browser (SSH)."],
      "no-browser": ["", "Show the link if a browser is available, else a code."],
      workspace: ["SLUG", "The workspace this sign-in must be in."],
    },
  },
  "profile save": {
    also: "rightnow profile save work --workspace SLUG --workspace-id ID",
    line: "Save a workspace under a new local name.",
    more: "Use the slug and API ID from whoami. Sign in separately.\n" +
      "Start with a lowercase letter. Use up to 32 lowercase letters, digits, dashes or underscores.\n" +
      "Keep RIGHTNOW_PROFILE in this shell for checks and runs. Confirm with rightnow whoami. RIGHTNOW_TOKEN takes precedence.\n" +
      "Keep this workspace for deploy and kit pull. A kit key stays separate.",
    flags: { workspace: WORKSPACE_FLAG, "workspace-id": READ_WORKSPACE_ID,
      environment: ["LABEL", "Local label in the same format. It never changes the service address."] },
  },
  "profile list": { also: "rightnow profile list --json", line: "List local profiles. Only a person sees the names.", more: "Names stay out of JSON, pipes and coding agent output." },
  "profile show": { also: "rightnow profile show work", line: "Read a saved workspace. Only a person sees it.", more: "This does not check access. Run rightnow whoami with the profile selected to confirm it." },
  logout: { also: "rightnow logout --profile demo" },
  whoami: {
    also: "rightnow whoami --profile demo",
    line: "Show the signed-in workspace.",
    own: {
      says: ["Show who is signed in here, and in which workspace."],
      usage: "whoami",
      example: () => ["whoami"],
      groups: [],
    },
    more: "This checks with RightNow. JSON shows the workspace ID and slug. Confirm both before you resume a run.\n" +
      "A person orders on the Start page. Ordinary access covers the catalog and checks.\n" +
      "For RIGHTNOW_CONFIG_DIR, use one folder per workspace. Keep the same full path in each shell.\n" +
      "RIGHTNOW_TOKEN overrides the saved sign-in.",
    flags: { json: ["", "One JSON document on stdout. Run rightnow whoami --json"] },
  },
  prepare: {
    also: "rightnow prepare ORG/NAME --gpu KIND --count 2",
    arg: "MODEL", flags: { ...ORDER_FLAGS, "workspace-id": READ_WORKSPACE_ID,
      gpu: ["KIND", "One GPU type from rightnow catalog, or here for this computer.\nFor an unlisted GPU a check also sends maker, name, type, memory, free memory and free disk."],
      count: ["N", "Defaults to one for a named type. With here, the CLI reads the local count."],
      personal: ["", "Only for personal use on your own GPU, including one you rent."],
      agreed: ["CODE", "Only after a yes to the question in this answer."], watch: ["", "Wait for Start and follow the run."] },
    more: "Read each question. Use the command shown only if you agree. Only a workspace owner authorizes. Only the owner who pays agrees and presses Start. For a recorded call use rightnow check.",
  },
  optimize: {
    also: "rightnow optimize ORG/NAME --gpu here",
    own: {
      says: ["Prepare a run for your model and GPU.",
        "Review At most on the Start page.",
        "Only the owner who pays presses Start. No charge before Start."],
      usage: "optimize MODEL --gpu KIND [OPTIONS]",
      example: (model = "ORG/NAME") => ["optimize", model, "--gpu", "KIND"],
      groups: [["What you want:", {
        ...modelsFlag(),
        gpu: ["KIND", "Type, or here for this computer."],
        count: ["N", "GPUs per type. Default one, detected with here."],
        own: ["", "Your GPUs for production (default)."],
        personal: ["", "For personal use on your own GPU, including a rented one."],
        ...OWN_ORDER,
      }], ["With --gpu here:", {
        "no-lend": ["", "Show Start only. Otherwise, after your yes, this window lends your computer to the run."],
      }], ...OWN_ORDER_MORE],
    },
    sections: { "target-ms": "Goals", "yours-today": "Your numbers today", workspace: "Workspace", own: "Where to run", "check-sha256": "Start and status" },
    more: "Get ID and SLUG from rightnow whoami in JSON format.\nRun rightnow check for At most. It sends your model ID and settings to RightNow. It creates no order.\nIf Next offers the run you want, use it once with every flag.\nOpen the link once. Only the owner who pays presses Start there.\nA coding agent starts a new run with rightnow prepare.",
    arg: "MODEL",
    flags: { ...ORDER_FLAGS, ...modelsDigestFlag(),
      "workspace-id": ["ID", "Keep the ID from check. Confirm it with\n  rightnow whoami --json\nThe browser link can use a different ID."],
      "check-sha256": ["SHA256", "Keep this command's value. The Start wait has its own."],
      "start-sha256": ["SHA256", "Check the original Start address."],
      "start-only": ["", "Prepare the review page from check. Only the owner who pays can press Start."],
      prepared: ["SHOWN", "Keep the value from check. Start shows that check's result."],
      "start-attempt": ["ATTEMPT", "Use only with the original status wait."],
      "payment-shown": ["", "Use only when the status wait returned it."],
      until: ["done", "Keep it only on the wait that carries it.\nIt waits for Start, then follows the run."],
      "news-exit": ["0", "Keep it only on the wait that carries it."],
      timeout: ["SECONDS", "Keep the wait limit in the returned command. Never resubmit to recover a run."],
      wait: ["", "Run the status command shown with Start once.\nOnly a pending check can offer another read.\nAdding --wait yourself can submit a request."],
      own: ["", "Your GPUs for production (default)."],
      personal: ["", "Use your own GPU as checked, including a rented one."],
      between: ["HOURS", "Keep the local hours from check."],
      "no-lend": ["", "With --gpu here, show Start without lending this computer."] },
    usage: "Usage: rightnow optimize [OPTIONS] MODEL --gpu KIND",
  },
  check: {
    also: LOCAL_CHECK,
    own: {
      says: ["Check fit and the maximum run cost.",
        "Unless you use --dry-run, RightNow receives your model ID and settings. No order."],
      usage: "check MODEL --gpu KIND [OPTIONS]",
      example: (model = "ORG/NAME") => ["check", model, "--gpu", "KIND"],
      groups: [["What you want:", {
        ...modelsFlag(),
        gpu: ["KIND", "Type, or here for this computer."],
        count: ["N", "GPUs per type. Default one, detected with here."],
        own: ["", "Your GPUs for production (default)."],
        personal: ["", "For personal use on your own GPU, including a rented one."],
        between: ["HOURS", "Set local hours of use, such as 20:00-06:00."],
        ...OWN_ORDER,
        "dry-run": ["", "Preview typed settings locally. Nothing is sent."],
      }], ...OWN_ORDER_MORE, ["If the model's owner wants your signature first:", {
        wait: ["", "Wait for your signature, then show the check."],
        timeout: ["SECONDS", "Seconds to wait. Default 600, at most 3600."],
      }]],
    },
    sections: { wait: "Signature", revision: "Model and GPUs", "target-ms": "Goals", "yours-today": "Your numbers today", workspace: "Workspace" },
    more: "Use --dry-run for a local preview of typed settings. Otherwise RightNow receives your model ID and settings. It creates no order.\nPublic checks need no sign-in. For a private check or a run, sign in with rightnow login.",
    arg: "MODEL",
    flags: {
      "dry-run": ["", "Each preview starts fresh. Omit --yours-today.\nTyped settings need no sign-in or file. Nothing is sent.\n--gpu here reads local GPUs. Fit and cost stay unchecked."],
      own: ["", "Your GPUs for production (default)."],
      between: ["HOURS", "Use local hours, such as 20:00-06:00. The check omits them."],
      personal: ["", "For personal use on your own GPU, including a rented one. The check shows if it can start."],
      "body-sha256": ["SHA256", "For a coding agent: send only the check\nwhose preview was answered with a yes."],
      why: ["WORDS", `Start page only. Use gpu:WORD,target:WORD or either alone.\nFor gpu: ${WHY.gpu.join(", ")}.\nWith a target: ${WHY.target.join(", ")}.`],
      wait: ["", "If a signature is required, wait for you to sign before showing the check."],
      timeout: ["SECONDS", "Maximum wait in seconds, up to 3600. Default 600."],
      ...ORDER_FLAGS, "workspace-id": READ_WORKSPACE_ID,
    },
    usage: "Usage: rightnow check [OPTIONS] MODEL --gpu KIND",
  },
  catalog: { also: "rightnow catalog --all", more: "Read it first. Sends no model name and creates no order.\nWithout a sign-in it reads the public list and goals or points to the public page." },
  place: {
    also: "rightnow place --tell-me",
    own: {
      says: ["See if a place is free for a run on your own GPUs.", "Sign in with rightnow login.", "Nothing is charged while you wait."],
      usage: "place [OPTIONS]",
      example: () => ["place"],
      groups: [["What you want:", {
        "tell-me": ["", "Ask for a notice where RightNow offers it."],
        leave: ["", "Leave the queue."],
      }]],
    },
    more: "With no flags, only read availability. Nothing is charged while you wait.\nA sign-in is needed even to read. Sign in with\nrightnow login --request",
    flags: { "tell-me": ["", "Ask for a notice where RightNow offers it."],
      leave: ["", "Leave the queue. Omit --tell-me."],
      agreed: ["CODE", "For agents, pipes and JSON, --tell-me and --leave ask first.\nAfter a yes, use the code for that action."],
      workspace: WORKSPACE_FLAG, "workspace-id": READ_WORKSPACE_ID },
  },
  withdraw: {
    also: "rightnow withdraw RUN_ID --workspace SLUG --workspace-id ID",
    more: RUN_SAID_ACTS + "\nWithdrawal cannot be undone. Use the run page or confirm in your terminal.\nFor terminal withdrawal, sign in with\nrightnow login --request\nA signed-in page lookup checks status first.\nAgents, pipes and --json only return the run page. Check the workspace and run ID there.",
    arg: "RUN_ID",
    flags: { workspace: ["SLUG", "Check this workspace before a terminal withdrawal.\nFor a page link, only the status check uses this slug."],
      "workspace-id": ["ID", "Check the original ID before a terminal withdrawal.\nFor a page link, only the status check uses this ID.\n" + WORKSPACE_ID_SOURCE] },
  },
  stop: {
    also: "rightnow stop RUN_ID --workspace SLUG --workspace-id ID",
    more: RUN_SAID_ACTS + "\nIf our records show that our side failed,\nyour payment comes back to your balance by itself.\nYou don't need to press Stop for that.\nThis reads status if signed in. It sends no stop request. Check the workspace, run ID and any charge on the page first.",
    arg: "RUN_ID",
    flags: { workspace: ["SLUG", "Keep this workspace for the status check. The link does not check it."],
      "workspace-id": ["ID", "Keep the original ID for the status check only.\n" + WORKSPACE_ID_SOURCE] },
  },
  runs: {
    also: "rightnow runs --limit 5",
    own: {
      says: ["List your runs, newest first."],
      usage: "runs [OPTIONS]",
      example: () => ["runs", "--state", "running"],
      groups: [["Options:", {
        state: ["STATE", "Filter by a state in the table, such as running."],
        limit: ["N", "Maximum runs to show."],
        after: ["CURSOR", "Use the printed command for older runs."],
        workspace: ONE_WORKSPACE,
      }]],
    },
    more: "Confirm the workspace and exact run ID before following a run.",
    flags: {
      workspace: WORKSPACE_FLAG, "workspace-id": READ_WORKSPACE_ID,
      after: ["CURSOR", "Read one older page with permission.\nUse the cursor from the previous page.\nKeep the same workspace and filters."],
    },
  },
  run: {
    also: "rightnow run RUN_ID",
    own: {
      says: ["Show a run's state, result and kit.", "rightnow runs lists your runs. " + RUN_SAID],
      usage: "run RUN_ID [OPTIONS]",
      example: (id = "RUN_ID") => ["run", id, "--watch"],
      groups: [["Common:", {
        watch: ["", "Follow to the end. Ctrl-C stops updates and leaves the run going."],
        open: ["", "Open the run's page in your browser."],
      }], ["In a script:", {
        wait: ["", "Wait until something changes, then show the run."],
        until: ["done", "Wait until the run ends or needs you."],
        timeout: ["SECONDS", "Wait up to 10 minutes by default, or 24 hours with --until done."],
      }], ["More:", {
        workspace: ONE_WORKSPACE,
        "save-resume": ["NAME", "Save for 30 days or until sign-out. Keep the workspace ID and all checks."],
        resume: ["NAME", "Read a saved run. Add --watch or --open."],
        "agent-config": ["", "With --resume, print a private entry for status only. It includes IDs, slug and checks."],
      }]],
    },
    sections: { workspace: "Workspace", "save-resume": "Resume", revision: "Original checks", "question-shown": "Wait progress", profile: "Output and profile" },
    line: "Show a run's state, result, kit and page.",
    more: RUN_SAID + "\nTo resume, use the same run ID, workspace slug and workspace ID.",
    arg: "RUN_ID",
    flags: {
      watch: ["", "Follow the run and its kit, included in the price.\nUse separately from --wait, --until and --timeout.\nCtrl-C stops updates, leaving the run active."],
      wait: ["", "Print the run when it changes."],
      until: ["done", "Wait until completion, Start,\npayment or timeout."],
      timeout: ["SECONDS", "Default 10 minutes per change or 24 hours with\n--until done in your terminal."],
      "status-only": ["", "Read the state once for a person to review, without links or actions. Exit 3 means that they should read it, not that it failed.\nUse without --watch, --wait, --until,\n--timeout or --open."],
      open: ["", "Open the run's page in this computer's browser."],
      workspace: WORKSPACE_FLAG,
      "workspace-id": READ_WORKSPACE_ID,
      "save-resume": ["NAME", "Save this read for 30 days or until sign-out.\nKeep the workspace ID and all checks.\nUse your own terminal without --wait or --watch."],
      resume: ["NAME", "Read a saved run. Add --watch or --open.\nUse this instead of a run ID in your own terminal."],
      "agent-config": ["", "With --resume, print one MCP entry for status.\nKeep it private. It includes the run ID, workspace\nID, slug and checks. No settings are written."],
      revision: ["COMMIT", "Check the original model commit on this run.\nUse all 40 lowercase hexadecimal characters.\nKeep this option when resuming."],
      "run-model-sha256": ["SHA256", "Keep this value and --revision together.\nChecks the selected model locally on this run."],
      "run-page-sha256": ["SHA256", "Keep this value from the original run command.\nA changed or missing run page stops this read."],
      "run-settings": ["VALUE", "Keep this check of the original run settings."],
      "question-shown": ["ID", "With --wait, keep this value from the line that named it."],
      told: ["WORD", "With --wait --until done, keep this value\nfrom the line that named it."],
      heard: ["NUMBER", "With --wait --until done, keep this value\nfrom the line that named it."],
      "news-cursor": ["VALUE", "With --wait --until done, keep this value\nfrom the line that named it."],
      "news-exit": ["0", "With --wait --until done, end with 0 at news\nof a run that goes on."],
    },
    example: "rightnow run --workspace-id ID RUN_ID --watch",
  },
  logs: {
    also: "rightnow logs RUN_ID --tail 20",
    own: {
      says: ["Show stages, steps and time left.", "Read only. Filters can hide failures. " + RUN_SAID],
      usage: "logs RUN_ID [OPTIONS]",
      example: (id = "RUN_ID") => ["logs", id, "--follow"],
      groups: [["Common:", {
        follow: ["", "Stream events. Ctrl-C stops reading. The run continues."],
        tail: ["N", "Last N in the time range. Without a range, default 100."],
        search: ["TEXT", "Only events with this text."],
        since: ["TIME", "Only events from so long ago, such as 30m, 2h or 3d, or from a UTC time."],
        until: ["TIME", "Before this time. Use --after to continue a full page."],
        source: ["SOURCE", "box for the run, host for its setup and delivery."],
      }], ["More:", {
        limit: ["N", "One page of 1 to 200 events, from the first event on."],
        after: ["CURSOR", "Continue from a cursor. Use --after=@last with --follow for the saved place."],
        workspace: ONE_WORKSPACE,
      }]],
    },
    sections: { tail: "Events", since: "Filters", workspace: "Workspace" },
    line: "Show stages, steps and time left.",
    more: RUN_SAID + "\nReads only. To resume, use the same run ID, workspace slug and workspace ID.\nSource and search filters can hide failures.",
    arg: "RUN_ID",
    flags: {
      follow: ["", "Stream events. Ctrl-C stops reading. The run continues."],
      "poll-after": ["SEC", "Delay one read by the previous poll_after_s (1 to 30 seconds). Keep --workspace-id, cursor and filters. Wait longer outside the CLI. Omit --follow."],
      tail: ["N", "Last N events in the time range. Without a range, default 100."],
      limit: ["N", "Read 1 to 200 events before filters. Start at the first event of the latest attempt or use --after. Omit --tail and --follow."],
      since: ["TIME", "From a UTC time or duration ago, such as 30m, 2h or 3d. A range reads up to 1000 events or 1000 pages. Continue with --after."],
      until: ["TIME", "Before a UTC time or duration ago. Does not stop --follow."],
      source: ["SOURCE", "Choose box for the run or host for setup and delivery.\nEvents with an unknown source stay visible."],
      search: ["TEXT", "Search the selected events locally after --tail or --limit.\nIgnores case. Keep the same search when you resume."],
      after: ["CURSOR", "The cursor of the last page, named next in JSON.\nWait poll_after_s seconds first. With --follow, --after=@last uses the place saved for this sign-in and run."],
      workspace: WORKSPACE_FLAG,
      "workspace-id": READ_WORKSPACE_ID,
    },
    example: "rightnow logs --workspace-id ID RUN_ID --follow --after=CURSOR",
  },
  "kit pull": {
    also: "rightnow kit pull RUN_ID --dir KIT_HOME --expect-kit KIT_ID",
    sections: { "expect-kit": "Download checks", post: "Reporting" },
    line: "Download a kit and check its signature and every file.",
    more: "Installs nothing. " + RUN_SAID_ACTS + "\n" + KIT_FOLDER_HELP + "\n" +
      "A copy works on your other Linux machines with the same GPU type and engine version. Copy the kit folder whole, with hidden files and file modes. It must belong to the user who runs rightnow there, and no other user may write to it. kit check, warm, verify and serve need no sign-in there.",
    details:
      "One checked copy can be reused offline. Workspace checks and keys for servers always ask RightNow.\n" +
      "Downloads per run have an hourly limit. Check a copy with kit check before downloading again.\n" +
      "On Linux, match the GPU type and engine version. Copy the whole folder, including hidden files and permissions. Only the user running rightnow may own and write it. Local check, warm, verify and serve need no sign-in.\n" +
      "For offline use, pack one file with rightnow kit pack KIT_DIR.\n" +
      "On Linux, rightnow update KIT_HOME --check --no-send checks for updates without switching.\n" +
      "Error codes stay here unless you use --post.\n" +
      "Kits for your Python code use write-protected folders. To delete one on Linux or macOS, run chmod -R u+w FOLDER first.\n" +
      "Allow HTTPS on port 443 to www.rightnowai.co for access. Downloads use kits.rightnowai.co and storage.googleapis.com. Keep the download link private.",
    arg: "RUN_ID",
    flags: { dir: ["DIR", "Kit home. Defaults to the current folder. Use a separate folder for each run."], gpu: ["KIND", "The GPU type whose kit to pull, or here for this computer's GPU (default: the run's best fit)."],
      refresh: ["", "Ask RightNow for the current kit and check access even with a checked local copy."], shared: SHARE_KIT_FLAG, ...DOWNLOAD_FLAGS,
      post: ["", "Tell RightNow the error code of a refused kit."], "no-send": ["", "Keep error codes local (default)."] },
  },
  "kit status": {
    also: "rightnow kit status",
    line: "List kits on this computer or show the current and previous kits in a kit home.",
    more: "A running deploy confirms a matching process. It cannot confirm traffic.\n" +
      "Read signed files and saved model metadata. No new verification, service or hardware checks.\n" +
      "A kit folder selects its home if listed there. Otherwise only that folder is read.\n" +
      "On Linux, check progress with the exact downloaded folder.\nrightnow kit status KIT_DIR --progress",
    flags: {
      history: ["", "With permission, list signed copies by creation time. Check for omissions."],
      process: ["", "With permission, compare Linux deploy records and processes with both saved checks. A match cannot confirm which kit serves traffic."],
      progress: ["", "Check the verification process with permission.\nUse the exact kit folder without --history or\n--process. This does not confirm a result."],
      "poll-after": ["SEC", "Wait 1 to 30 seconds before one status read.\nUse --progress or --process without --history.\nCtrl-C cancels only the status read."],
    },
    arg: "[KIT_HOME or KIT_DIR]",
  },
  "kit check": {
    also: "rightnow kit check KIT_DIR --model MODEL_DIR",
    line: "Check the kit's files and compatibility.",
    more: "Runs nothing. A folder name can match even when the weights differ. Use kit verify for answers and speed.",
    arg: "KIT_DIR",
    flags: { model: ["DIR", "The folder with the model's weights. Its name can indicate the revision."] },
  },
  "kit warm": { also: "rightnow kit warm --model MODEL_DIR KIT_DIR --quiet", line: "Run the kit's warm step once, before traffic.", more: "Use idle GPUs. A private kit must pass verification on the same model folder first.", arg: "KIT_DIR", flags: { model: MODEL_DIR_FLAG, "allow-unread-gpus": UNREAD_GPUS_FLAG } },
  "kit verify": {
    also: "rightnow kit verify --model MODEL_DIR KIT_DIR",
    sections: { whole: "Test", last: "Saved results", detach: "Execution" },
    line: "Compare answers and speed on your GPUs with and without the kit.",
    more: "For a new check on idle GPUs, use rightnow kit verify --model MODEL_DIR KIT_DIR.\n" +
      "On a GPU in use, the same line can compare the answers alone if it sees enough free GPU memory. It asks first.\n" +
      "That says nothing about speed. Without that room it refuses and starts nothing. Older kits always refuse a GPU in use.\n" +
      "The example reads progress or saved results. Reports stay local unless you use --post.",
    details:
      "Results stay on this machine under your system account. Signing in to a workspace does not restore them.\n" +
      VERIFY_CACHE_HELP,
    arg: "KIT_DIR",
    flags: {
      model: MODEL_DIR_FLAG,
      "no-send": ["", "Keep this check local. Cannot be used with --post, --report-sha256 or --retry-report."],
      post: ["", "Send measurements or a failure code to the run."],
      whole: ["", "Run the full test. A first look takes minutes and cannot be shared. Older kits always run the full test."],
      second: ["DIR", "Give the second model folder once if kit check asks for it."],
      line: ["FILE", "Local JSON for a custom engine start. List secrets by name only. Never sent."],
      sounds: ["DIR", "If requested, use one folder per language. Use 16-bit WAV files at least two seconds long. Recordings stay local and out of reports."],
      requests: ["PATH", "Give a folder of pictures, texts or what else the model reads, or the original file with one request per line. See kit check for accepted files. Examples, names and answers stay local."],
      table: ["FILE", "With --requests, save both times and results in a new CSV. Never overwrites a file."],
      "table-names": ["", "Include example names in --table. Otherwise use numbers in filename order."],
      beside: ["URL", "Compare with a local server of the same model, such as http://127.0.0.1:8000. It keeps running and receives synthetic requests. You are asked first."],
      "key-from": ["NAME", "For the --beside server key, give the name of the variable that holds it, never the key."],
      yes: ["", "With --beside, start without the question. Only for you, at your own terminal."],
      agreed: ["CODE", "For --beside or answers-only checks on busy GPUs. After your yes, an agent can use the first reply's code once within 24 hours."],
      last: ["", "Read progress or results without measuring. Keep the kit folder and --model. A running check keeps its reporting choice."],
      "report-sha256": ["SHA256", "With --last --post, send only the reviewed report. Copy its saved SHA256."],
      "retry-report": ["", "Retry one unconfirmed send after reviewing the same report.\nKeep --last, --post, --model and --report-sha256."],
      workspace: ["SLUG", "For a reviewed Send, keep the original slug\nand --workspace-id together. Omit both for a local read."],
      "workspace-id": ["ID", "Check the API workspace ID and slug from whoami\nbefore sending. Requires --last, --post, --model\nand --report-sha256."],
      detach: ["", "Linux only. Run in the background, read it with --last."],
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
      "as-root": AS_ROOT_FLAG,
    },
  },
  "kit serve": {
    also: "rightnow kit serve KIT_DIR --json --model MODEL_DIR -- --port 8080",
    line: "Serve the kit in the foreground.",
    more: `${KIT_START_HELP}\nAfter an engine upgrade, --run can serve stock where this kit ran before.`,
    details: KIT_ASK_HELP,
    arg: "KIT_DIR [-- ENGINE_ARGS]...",
    flags: { ...KIT_RUN_FLAGS, "allow-unread-gpus": UNREAD_GPUS_FLAG, "as-root": AS_ROOT_FLAG, second: ["DIR", "Only for a kit that names a second model. Give it once, here or to kit verify."],
      agreed: ["CODE", "Keep only in the returned service command after you approve skipping the kit check."] },
  },
  "kit rollback": {
    also: "rightnow kit rollback KIT_DIR --json --model MODEL_DIR -- --port 8080",
    line: "Return to your own engine.",
    more: "Kits with their own test only print steps back to your server or code.\nOlder kits run the stock engine in the foreground.\n" +
      "Stop the existing server before reusing its port.\n" +
      "To select the previous kit, see rightnow update --back --help.\n" + KIT_START_HELP,
    arg: "KIT_DIR [-- ENGINE_ARGS]...", flags: KIT_RUN_FLAGS,
  },
  "kit manifest": {
    also: "rightnow kit manifest --image IMAGE_REF --replicas 2 KIT_DIR",
    sections: { name: "Deployment", "kit-claim": "Volumes" },
    line: "Print a Kubernetes Deployment and Service for an engine other pods can reach.",
    more: "Save the output to kit.yaml. Nothing is applied.",
    details:
      "Both stock and optimized pods run as a non-root user. Include python3 and set a numeric user ID in the image. Allow reads on both volumes and writes to /tmp.\n" +
      "An optimized kit also needs a signed rightnow CLI that supports kit verify --no-send. The 2.6.19 release lacks this flag.\n" +
      "Use a writable, root-owned /tmp with the sticky bit set. Allow space for a private kit copy and caches. Let the pod create /tmp/rightnow.\n" +
      "At every start, an optimized pod verifies a fresh copy locally on its GPUs before serving. On failure, that pod serves nothing, not even stock. Fix the volume or image before restarting.\n" +
      "The Service allows all clients. Use a NetworkPolicy to restrict access to trusted clients.\n" +
      "Keep the kit and model volumes read-only. Keep credentials out of the manifest.\n" +
      "A stalled rollout does not roll back automatically. Save the revision and preserve both volumes.\n" +
      "Begin with one pod. Once it answers, print the file again with the number that you want in --replicas.",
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
    also: "rightnow kit pack KIT_DIR --out kit.tar",
    line: "Pack a kit for offline use.",
    more: "A run ID downloads the kit first. The archive includes the signed kit and instructions.\n" +
      "They cover unpacking, checks and what else to bring.\n" +
      "Run permissions survive packing on Windows.\n" +
      "No sign-in, key or computer name goes in.\n" +
      "The CLI comes from releases.rightnowai.co over HTTPS. Its signature is checked. If unavailable, the archive omits it and explains how to bring it.",
    arg: "RUN_ID or KIT_DIR",
    flags: { out: ["FILE", "Default rightnow-kit-ID.tar here. Never replaces a file."],
      arch: ["ARCH", "x64 or arm64, where the kit does not say it. Default: x64."],
      // This command has no --post, so its workspace checks name none.
      workspace: ["SLUG", "Check the slug before downloading."],
      "workspace-id": ["ID", "Check the original API workspace before downloading.\n" + READ_WORKSPACE_ID[1]] },
  },
  deploy: {
    also: "rightnow deploy RUN_ID --dir KIT_HOME --model MODEL_DIR",
    sections: { "expect-kit": "Download checks", post: "Reporting", on: "Local service" },
    line: "Prepare a run's kit to serve here.",
    more: DEPLOY_ID + "\nWithout a key, a person at their own terminal can use last for the newest run.\n" +
      "Measurements and error reports stay here unless you use --post.\n" +
      "A first check can use your GPUs for minutes. Approve it only on idle GPUs.\n--start requires your own terminal, even with --yes.",
    details: KIT_FOLDER_HELP + "\nUse the returned status command unchanged. It keeps the original reporting choice.\n" +
      "For a process manager, use the verified kit and model folders with\n" +
      "rightnow kit serve KIT_DIR --run --model MODEL_DIR",
    arg: "RUN_ID",
    flags: {
      dir: ["DIR", "Defaults to ~/rightnow/RUN_ID. To reuse a download from kit pull, pass its exact kit folder."],
      model: ["DIR", "The model's folder (default: the one kit check finds)."],
      "resume-kit": ["VERIFY_REF", "Read the original verification using the returned reference and folders."],
      "background-warm": ["", "Ask first. Warm and verify a public kit in the background on the first call."],
      gpu: ["KIND", "The GPU type to deploy for (default: the run's best fit)."],
      ...DOWNLOAD_FLAGS,
      post: ["", "Send the measurements of a new check, or its error code, to the run."],
      "no-send": ["", "The default. A running check keeps its reporting choice."],
      on: ["here|rightnow", "here (default). rightnow is refused: RightNow does not host kits."],
      start: ["", "Recheck and start the verified kit with --yes. Never run as root. Never stops your existing server."],
      yes: ["", "Confirm --start in your own terminal."],
      port: ["PORT", "With --start, choose a free port from 1024 to 65535."],
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
      "stop-instance": ["ID", "Keep the value from the returned Stop command to match this launch."],
      stop: ["", "Stop only this local kit. Exit 7 means still stopping. Check the process before starting stock."],
    },
  },
  update: {
    also: "rightnow update --offline KIT_DIR",
    // The install line stays whole on a line of its own, so a person copies it as it is.
    sections: { "expect-previous": "Selection", "retry-check": "Verification", "no-send": "Reporting and GPU use" },
    more: `Use --check first. Neither folder changes.\nVerify on idle GPUs. Switching requires a pass on the same model folder, even with --back.\n` +
      `For the stock engine, see rightnow kit rollback --help.`,
    details: `For RightNow CLI upgrades, see rightnow version --human\n${upgradeHelp}`,
    arg: "KIT_DIR",
    flags: {
      model: MODEL_DIR_FLAG,
      check: ["", "Check for a newer kit without changes. On Linux, check hardware before suggesting Serve."],
      offline: ["", "Read the local kit only. Skip both the run and the public model lookup on Hugging Face."],
      back: ["", "Select the previous kit locally. Use the model folder verified with that kit.\nStarts nothing. Running servers stay unchanged. Check the GPU before serving."],
      "expect-previous": ["KIT_ID", "With --back, restore only this kit. Name the current kit folder, so both IDs must match."],
      "expect-kit": ["KIT_ID", "Use this kit ID with the exact current kit folder. Review the offer from --check first."],
      "from-selection": ["REF", "Keep the original reference and the same kit and model folders."],
      "from-offer": ["REF", "Keep this reference with --from-selection. Use the exact command from --check after you approve the new kit."],
      "retry-check": ["", "Review the failed or interrupted check first. Approve GPU use again before retrying. This leaves the current kit selected and sends no report."],
      "finish-update": ["REF", "After verification passes, approve the switch before using the original finish command."],
      "no-verify": ["", SKIP_VERIFY_HELP],
      "no-send": ["", "The default. A running check keeps its reporting choice."],
      detach: ["", "Run verification in the background. Use kit verify --last with the new kit and same --model. Repeating update can switch kits."],
      post: ["", "Send the new kit's verify numbers, or its error code, to the run."],
      "background-warm": ["", "With --check, prepare a background update. Review the returned command first."],
      shared: SHARE_KIT_FLAG,
      "allow-unread-gpus": UNREAD_GPUS_FLAG,
    },
  },
  // Not a command of COMMANDS: main.ts prints its help through commandHelp, with the same Usage and Options.
  mcp: {
    also: "rightnow mcp --config --read-only --human",
    more: "Your host starts it over stdio. One reply lists tools from check to kit.\n" +
      "Find guide steps in host resources.\n" +
      "Prompts include rightnow_plan, rightnow_continue and rightnow_review_kit.\n" +
      "Choosing a prompt grants no permission to act.",
    flags: { config: ["", MCP_CONFIG], all: ["", MCP_ALL], "version-only": ["", MCP_VERSION_ONLY], "plan-only": ["", MCP_PLAN_ONLY], "read-only": ["", MCP_READ_ONLY],
      "run-only": ["RUN_ID", "Read one run with your sign-in. See --run-only --help for workspace requirements and checks."],
      workspace: ["SLUG", RUN_ONLY_PARAMS[0].description], "workspace-id": ["ID", RUN_ONLY_PARAMS[1].description],
      revision: ["COMMIT", RUN_ONLY_PARAMS[2].description], "run-model-sha256": ["HASH", RUN_ONLY_PARAMS[3].description],
      "run-page-sha256": ["HASH", RUN_ONLY_PARAMS[4].description], "run-settings": ["CHECK", RUN_ONLY_PARAMS[5].description] },
    example: "rightnow mcp --config --human",
  },
  "setup agent": {
    also: "rightnow setup agent --target claude --dry-run",
    line: "Set up coding agents on this computer, and sign in.",
    more: "Review files in your terminal. Enter writes nothing. What you changed in those files stays. No key and no sign-in goes into them.\nClaude Code setup checks your sign-in with RightNow. Previews skip this check. It keeps existing permissions. A new sign-in uses ordinary access. Authorize rightnow login --request separately if needed.\nCodex previews can show your CLI path. By default, only rightnow_version is enabled. No sign-in.",
    flags: {
      show: ["", "Show guide and tool versions and what setup would change. Reads only."],
      target: ["AGENT", "Use claude for its skill or codex to preview MCP settings. Defaults to all detected agents."],
      project: ["[DIR]", "Share the skill in .claude here or in DIR. It includes no local path."],
      force: ["", "Replace or remove edited or newer RightNow skills. Leaves links and your own files alone."],
      workspace: ["SLUG", "The workspace to sign in to, when it signs in."],
      "dry-run": ["", "Preview changes without writing."],
      "plan-only": ["", "Preview local planning in Codex only. The host may retain typed settings."],
      remove: ["", "Undo setup with rightnow setup --remove. Keep your changes."],
    },
  },
};

/** What a help screen reads of a command: its words, summary and params (`rightnow mcp` is helped the same way). */
type HelpSubject = Pick<Command, "words" | "summary" | "params"> & Pick<Partial<Command>, "short">;
/** A flag as its help writes it, its short form before it. */
function flagKey(cmd: HelpSubject, name: string, value: string): string {
  const letter = Object.entries(cmd.short ?? {}).find(([, flag]) => flag === name)?.[0];
  return `${letter ? `-${letter}, ` : ""}--${name}${value ? ` ${value}` : ""}`;
}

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
  { do: "Follow next when offered. If stopped, wait. Use data.resume after the person acts. Ask one question at a time. When ready, show data.say and use next to watch.",
    run: commandLine([selfBin(), "prepare", "ORG/NAME", "--gpu", "here", "--json"]) },
  { do: "A line in data.if_yes waits: show data.say and data.question, and run it only after a yes. Only the person authorizes, agrees, presses Start and pays.",
    run: "data.if_yes.argv" },
  { do: "Use data.executable for every later call.", run: "rightnow version --json" },
] as const;
const BEGIN = {
  start_here: START_HERE,
  ...(OWN ? { on_their_own_gpus: OWN.OWN_START } : {}),
  guide: "Full guide: rightnow guide --json",
  for_people: "For text that a person reads, add --human.",
} as const;

/** Only local run facts belong before start_here. The offer can also hold a run whose full order has not arrived. */
function firstRun(env: Record<string, string | undefined>) {
  const here = lentHere(env);
  if (here?.what !== "run") return;
  const id = here.run ?? here.held_by;
  return { state: here.works ? "run" : here.stopped ? "stop_unconfirmed" : "waits", ...(id && { run_id: id }), ...(here.until_utc && { until_utc: here.until_utc }) };
}

/** `rightnow` alone, for an agent. The text is the same help as ever. */
export function firstAnswer(offered = false, env: Record<string, string | undefined> = process.env): Result {
  let run;
  try { run = firstRun(env); } catch { /* Help still works when this home cannot be read. */ }
  return { command: "help", text: firstHelp(), data: { ...(run && { run_here: run }), ...BEGIN,
    commands: Object.fromEntries(HELP_GROUPS.map(g => [g.title, Object.fromEntries(g.items)])),
    details: "All commands with their options: rightnow help all --json. One command: rightnow COMMAND --help --json", version: VERSION },
    ...((run || offered) && { next: [{ ...nextStep(["connect"], null, run ? { status: true } : { show: true }), tool: null }] }) };
}

/** This sign-in's workspace offers this computer now. Read here alone, with no request. */
export const offerStands = (): boolean => offerShown(process.env) !== null;

/** Only the display order changes. Command matching keeps its own order. */
const agentCommands = () => [...HELP_GROUPS.flatMap(g => g.items.flatMap(([name]) => {
  const hit = find([name]);
  return hit ? [hit.cmd] : groupInOrder(name);
})), MCP_HELP as unknown as Command];

/** Help as a result: the text for a person, the commands as JSON under --json. */
export function helpResult(cmds: readonly Command[], text: string, selection?: Selection): Result {
  return { command: "help", data: { ...(cmds.length === COMMANDS.length ? BEGIN : {}), version: VERSION, commands: cmds.length === COMMANDS.length ? agentCommands().map(briefEntry) : cmds.map(c => helpEntry(c, selection)), ...(cmds.length === COMMANDS.length ? { details: "rightnow COMMAND --help --json" } : {}), ...(cmds.length === COMMANDS.length ? { mcp: { words: ["mcp"], summary: MCP_SUMMARY } } : {}) }, text };
}

/** `rightnow --help`: the first screen. An agent gets each command by its words and one line, and where the options stand. */
export function topHelp(): Result {
  return { command: "help", text: firstHelp(), data: { ...BEGIN, version: VERSION,
    commands: agentCommands().map(c => ({ words: [...c.words], summary: personLine(c) })),
    details: "rightnow COMMAND --help --json", all_commands_with_options: "rightnow help all --json", every_option_in_full: "rightnow help COMMAND --all --json", mcp: { words: ["mcp"], summary: MCP_SUMMARY } } };
}

/** One command's help, short, or whole for `rightnow help COMMAND --all`. */
export function focusedHelp(cmd: Command, selection?: Selection, whole = false): Result {
  if (whole) return helpResult([cmd], commandHelp(cmd, undefined, { selection }), selection);
  return { command: "help", data: shortData(cmd, selection), text: shortHelp(cmd, undefined, { selection }) };
}

/** The commands under a first word (`rightnow kit --help`): one line each. With `--all`, each of them whole. */
export function groupResult(word: string, whole = false): Result {
  const group = groupInOrder(word), text = groupHelp(word), data = helpResult(group, text);
  if (whole || dataFits(data.data)) return data;
  if (group.length === 1) return { ...data, data: shortData(group[0]!) };
  return { ...data, data: { version: VERSION, commands: group.map(c => ({ words: [...c.words], summary: personLine(c) })), details: `rightnow ${word} COMMAND --help --json`, every_option_in_full: `rightnow help ${word} --all --json` } };
}

/** The rows of short-help.ts, and that of `connect`, whose words all stand in src/own. */
const manifestHelp = SHORT_HELP["kit manifest"]!;
const SHORT: Readonly<Record<string, ShortHelp>> = {
  ...SHORT_HELP,
  "kit manifest": { ...manifestHelp, says: MANIFEST_SCOPE + "\n" + manifestHelp.says, agent: MANIFEST_SCOPE + " " + manifestHelp.agent },
  ...(OWN ? { connect: connectShort(OWN) } : {}),
};
function connectShort({ CONNECT_HELP: own, connectCommand }: NonNullable<typeof OWN>): ShortHelp {
  const page = Object.fromEntries(["show", "hours", "fetch-model", "ask-each", "stop", "agreed"].map(name => [name, own.short[name] ?? own.flags[name]![1].split("\n").join(" ")]));
  // An agent also reads that it is asked before a paid run ends, and what one yes is good for: the last sentence of each.
  const rule = (name: string): string => `${page[name]} ${connectCommand.params.find(p => p.name === name)!.description.split(/(?<=\.) /).at(-1)}`;
  return {
    page: { show: "", hours: "", "fetch-model": "", "ask-each": page["ask-each"]!, agreed: page.agreed! },
    options: { ...page, "ask-each": "Only for a person at their own terminal.", stop: rule("stop"), agreed: rule("agreed") },
    // Keep the yes, the price and what ends a run. The complete page also explains how to begin.
    says: [own.line, ...own.more.split("\n").filter(line => !/new lend|rightnow doctor|rightnow optimize/.test(line))].join("\n"),
  };
}
const rowOf = (cmd: HelpSubject, options: HelpOptions): string => cmd.words.join(" ") + (options.selection?.chosen ?? (options.mcpMode && options.mcpMode !== "full" && options.mcpMode !== "all" ? ` --${options.mcpMode}` : ""));
const shortOf = (cmd: HelpSubject, row: string): ShortHelp | undefined => SHORT[row] ?? SHORT[cmd.words.join(" ")];
/** The one line that shows everything. */
const wholeLine = (row: string): string => `rightnow help ${row} --all`;

/** The options as an agent reads them in the short form: all by name, the ones most people need with a few words. */
function shortParams(cmd: HelpSubject, params: Command["params"], short: ShortHelp) {
  return params.filter(p => !p.unoffered || (!p.waits && short.asked?.includes(p.name))).map(p => {
    const said = short.options[p.name], description = said && cmd.words[0] === "guide" && p.name === "step" ? GUIDE_TOPICS.map(([n, title]) => `${n}. ${title}`).join("\n") + "\n" + said : said;
    return { name: p.name, ...(p.required ? { required: true } : {}), ...(p.positional ? { positional: true } : {}), ...(p.enum ? { enum: [...p.enum] } : {}), ...(description ? { description } : {}) };
  });
}

/** The short form as JSON. Every option that is offered stands there by its name, so that an agent can look one up before it uses it. */
function shortData(cmd: Command, selection?: Selection): object {
  const whole = helpResult([cmd], "", selection).data as { version: string; commands: ReturnType<typeof helpEntry>[] };
  const row = rowOf(cmd, { selection }), short = shortOf(cmd, row);
  if (!short || dataFits(whole)) return whole;
  const { params, summary, ...entry } = whole.commands[0]!;
  return { version: VERSION, commands: [{ ...entry, summary: selection ? summary : short.agent ?? summary, params: shortParams(cmd, selection?.params ?? cmd.params, short) }], details: wholeLine(row) + " --json" };
}

/** `rightnow mcp --help --json` keeps a document of its own. */
export function mcpData(mode: McpMode, whole = false): object {
  const { summary, params } = mcpHelpSubject(mode), row = rowOf(MCP_HELP, { mcpMode: mode }), short = shortOf(MCP_HELP, row);
  const all = { name: "mcp", summary, flags: params.map(({ name, description }) => ({ name, description })) };
  return whole || !short || dataFits(all) ? all : { name: "mcp", summary, flags: shortParams(MCP_HELP, params, short), details: wholeLine(row) + " --json" };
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
  return [
    ...wrap("Preview Codex without signing in. The default allows only a version check.", columns),
    exampleLine(codexExample(columns), columns), "",
    ...wrap("Plan locally in Codex. Codex may retain typed settings.", columns),
    exampleLine(codexExample(columns, "rightnow setup agent --target codex --plan-only"), columns), "",
  ];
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
    ...wrap(explain ? "Preview Claude Code setup. This skips the sign-in check." : "Preview Claude Code setup", columns),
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

/** What `rightnow --help` prints: one screen. Everything else stands at `rightnow help all`, which its last lines name. */
export function firstHelp(columns = helpWidth(), terminal = process.stdout.isTTY === true): string {
  const known = new Map(HELP_GROUPS.flatMap(g => g.items)), show = (line: string) => helpExample(line, terminal);
  const width = Math.max(...FIRST_GROUPS.flatMap(g => g.lines.map(name => name.length)));
  return [
    ...wrap("Usage: rightnow COMMAND [OPTIONS]", columns), "",
    ...wrap("RightNow generates kernels for your model and your GPU.", columns - 2).map(l => "  " + l),
    ...labelled("  Prepare:  ", show("rightnow prepare MODEL --gpu here"), columns),
    ...labelled("  Check:    ", show(FIRST_CHECK), columns),
    ...wrap("Runs use your GPUs. On that computer use --gpu here. Read each question and continue only if you agree. The owner who pays presses Start in the browser.", columns - 2).map(l => "  " + l),
    ...labelled("  Set up:   ", show("rightnow setup"), columns),
    ...FIRST_GROUPS.flatMap(g => ["", `${g.title}:`,
      ...keyRows(g.lines.flatMap(name => known.has(name) ? [[name, known.get(name)!] as const] : []), columns, width, true)]),
    "", "rightnow COMMAND --help", "--json for agents. -q for quiet.",
    ...wrap("Use upgrade for the CLI and update for a kit. See profile, completion and mcp.", columns),
    "More: rightnow help all",
  ].join("\n");
}

/** `rightnow help all`: the long page, with the commands and the variables that it otherwise only names. */
export function allHelp(columns = helpWidth(), terminal = process.stdout.isTTY === true): Result {
  const page = helpResult(COMMANDS, helpText(columns, terminal));
  return { ...page, data: { ...page.data as object, environment: Object.fromEntries(ENVIRONMENT) } };
}

/** The long page itself: every command with its line, every variable, and how to begin and go on. */
export function helpText(columns = helpWidth(), terminal = process.stdout.isTTY === true): string {
  const width = Math.max(...HELP_GROUPS.flatMap((g) => g.items.map(([name]) => name.length)));
  const show = (line: string) => helpExample(line, terminal);
  const example = show(FIRST_CHECK);
  const previewHelp = show("rightnow check --dry-run --help");
  const notes = columns >= "  Check:   ".length + example.length ? "           " : "  ";
  return [
    ...wrap("Usage: rightnow [OPTIONS] COMMAND [ARGS]...", columns),
    "",
    ...["RightNow generates kernels for your model and your GPU.", "What wins is yours to keep."].flatMap((said) => wrap(said, columns - 2)).map((l) => `  ${l}`),
    ...wrap(SAME_CLI, columns - 2).map((l) => `  ${l}`),
    ...labelled("  Prepare:  ", show("rightnow prepare MODEL --gpu here"), columns),
    ...labelled("  Set up:  ", show("rightnow setup"), columns),
    ...labelled("  Agent:   ", show("rightnow guide"), columns),
    ...labelled("  Today:   ", show("rightnow catalog"), columns),
    ...labelled("  Sign in: ", show("rightnow login"), columns),
    ...labelled("  Check:   ", example, columns),
    ...[
      "Sends your model ID and settings to RightNow. Creates no order.",
    ].flatMap((line) => wrap(line, columns - notes.length).map((l) => notes + l)),
    ...[
      "Runs use your GPUs. On that computer use --gpu here. The owner who pays presses Start in the browser.",
    ].flatMap((line) => wrap(line, columns - 2).map((l) => "  " + l)),
    ...labelled("  Guide:   ", show("rightnow guide --help"), columns),
    ...labelled("  Plan:    ", show("rightnow guide --plan"), columns),
    ...labelled("  Account: ", show("rightnow whoami"), columns),
    ...labelled("  Preview: ", show(LOCAL_CHECK), columns),
    ...wrap("Keep --dry-run to preview offline. Nothing is sent.", columns - notes.length).map(l => notes + l),
    ...HELP_GROUPS.flatMap((g) => ["", `${g.title}:`, ...keyRows(g.items, columns, width, true)]),
    "",
    "Environment:", ...keyRows(ENVIRONMENT, columns), "",
    "More:", ...labelled("  Help on one: ", "rightnow COMMAND --help", columns),
    "",
    "Options:",
    ...keyRows([JSON_ROW, ["--human", "Text for a person, even in a coding agent's shell."], ["-q, --quiet", "Show changes without motion or colour."], HELP_ROW], columns),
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
    ...(word === "kit" ? [...wrap("With the new Python lines, set RIGHTNOW_KIT=off and restart your program to load the original.", columns), ""] : []),
    ...(word === "profile" ? [
      ...wrap("Set RIGHTNOW_PROFILE in the shell you use for sign-in and runs. RIGHTNOW_TOKEN takes precedence. Your default sign-in stays unchanged.", columns), "",
      ...wrap("Use profiles with login, whoami, logout, catalog, check, prepare, optimize, runs, run, logs, stop, deploy and kit pull. A kit key stays separate.", columns), "",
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
  const key = (name: string, value: string) => flagKey(cmd, name, value);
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
  [...wrap("Every option, for a script or a coding agent:", columns), exampleLine(ownLine("help", ...cmd.words, "--all", "--json"), columns)];

/** Two examples and up to five options. A selected operation keeps its own examples and restrictions. */
export function shortHelp(cmd: HelpSubject, columns = helpWidth(), options: HelpOptions = {}): string {
  const whole = commandHelp(cmd, columns, options), row = rowOf(cmd, options), short = shortOf(cmd, row);
  const focused = !!options.selection || row !== cmd.words.join(" ");
  if (focused && textFits(whole)) return whole;
  const { selection } = options, terminal = process.stdout.isTTY === true, mine = personsScreen() && !selection;
  const person = PERSON_HELP[cmd.words.join(" ")] ?? {}, own = mine ? person.own : undefined;
  const params = selection?.params ?? cmd.params, theirs: Readonly<Record<string, readonly [string, string]>> = Object.assign({}, ...(own?.groups.map(([, flags]) => flags) ?? []));
  const choices = short?.page ?? short?.options;
  const names = new Set([...Object.keys(choices ?? {}), ...(focused ? [] : Object.keys(person.flags ?? {})), ...(short ? [] : params.map(p => p.name))]);
  const rows = [...names].flatMap(name => {
    const f = params.find(p => p.name === name && !p.positional && !p.unoffered);
    if (!f || (mine && f.generated)) return [];
    const said = choices?.[name] || short?.options[name] || (theirs[name]?.[1] ?? person.flags?.[name]?.[1] ?? f.description).split(/\n|(?<=\.) (?=[A-Z])/)[0]!;
    return [[flagKey(cmd, name, theirs[name]?.[0] ?? person.flags?.[name]?.[0] ?? (f.type === "boolean" ? "" : f.type === "number" ? "N" : name.toUpperCase().replace(/-/g, "_"))), said] as const];
  }).slice(0, 5);
  // Keep the usage and first example of the complete page, including the selected executable.
  const lines = whole.split("\n"), first = whole.split("\nExample:\n")[1]?.split("\n\n")[0];
  const says = selection ? selection.note : own ? own.says.join("\n") : short?.says ?? [personLine(cmd), ...(person.more ? [person.more] : [])].join("\n");
  return [...lines.slice(0, lines.indexOf("")), "", ...says.split("\n").flatMap(line => wrap(line, columns - 2).map(l => `  ${l}`)),
    ...(cmd.words[0] === "guide" && !selection ? ["", "Guide steps:", ...keyRows(GUIDE_TOPICS, columns)] : []),
    ...(rows.length ? ["", "Options:", ...keyRows(rows, columns)] : []),
    ...(first ? ["", "Example:", first] : []),
    ...(!focused && person.also ? [exampleLine(helpExample(person.also, terminal), columns)] : []),
    "", ...labelled("Everything: ", helpExample(wholeLine(row), terminal), columns)].join("\n");
}

type HelpOptions = { mcpMode?: McpMode; selection?: Selection };
/**
 * `rightnow help run --all`: Usage with the argument and the flags it needs, the command's line, then one
 * column of options, each line wrapped under its own column within 80, and the example a person types. The agent's
 * summary and descriptions are in the same line with --json.
 */
export function commandHelp(cmd: HelpSubject, columns = helpWidth(), options: HelpOptions = {}): string {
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
  const key = (f: Param) => flagKey(cmd, f.name, value(f));
  const json = own.json ? ["--json", own.json[1]] as const : JSON_ROW;
  const describe = (f: Param) => {
    if (restricted && f.name === mode) return mode === "run-only" ? "Limit status reads to this run ID." : "Keep this restriction in the host entry.";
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
  const usage = selection?.usage ?? (mode === "run-only" ? "Usage: rightnow mcp --run-only RUN_ID --workspace SLUG --workspace-id WORKSPACE_ID [OPTIONS]"
    : mode ? `Usage: rightnow mcp --${mode} [OPTIONS]` : person.usage)
    ?? ["Usage: rightnow", ...cmd.words, "[OPTIONS]", ...(pos ? [person.arg ?? pos.name.toUpperCase()] : []), ...flags.filter((f) => f.required).map(key)].join(" ");
  const sections = !selection && !mode ? person.sections : undefined;
  const rowWidth = Math.max(...rows.map(([key]) => key.length));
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
    ...rows.flatMap((row, i) => {
      const title = sections && i < flags.length && sections[flags[i]!.name];
      return [...(title ? [title + ":"] : []), ...keyRows([row], columns, rowWidth)];
    }).map(line => {
      // The ID lookup explicitly needs JSON. Keep the selected path together after wrapping the description.
      const lookup = "rightnow whoami --json";
      if (!terminal || line.trim() !== lookup) return line;
      const selected = line.replace(lookup, () => helpExample(lookup, terminal));
      return selected.length <= columns ? selected : selected.trimStart();
    }),
    ...(!selection && person.details ? ["", "Details:", ...person.details.split("\n").flatMap(line =>
      line === installLine ? [exampleLine(line, columns)] : wrap(line, columns - 2).map(l => "  " + l))] : []),
    ...(cmd.words[0] === "guide" && !selection ? [
      "", "Copy a prompt for a local plan", exampleLine(helpExample("rightnow guide --plan", terminal), columns),
      "", "Read the first step offline", exampleLine(helpExample("rightnow guide --step 1", terminal), columns),
    ] : []),
    ...(cmd.words[0] === "run" && !selection ? ["", ...wrap("Wait up to 60 seconds for one change", columns),
      exampleLine(helpExample("rightnow run --workspace-id ID RUN_ID --wait --timeout 60", terminal), columns)] : []),
    ...(cmd.words[0] === "completion" && !selection ? ["", "Switch it on in the shell that is open:", ...Object.values(SWITCH_ON).map(line => exampleLine(line, columns)),
      ...wrap(POWERSHELL_FIRST, columns), ...POWERSHELL_ON.map(line => exampleLine(line, columns)),
      "", ...wrap(KEEP_EACH, columns), ...Object.values(KEEP_ON).flat().map(line => exampleLine(line, columns)), ...Object.values(KEEP_NOTE).flatMap(line => wrap(line, columns))] : []),
    ...(selection?.shell ? ["", ...wrap(selection.shell === "powershell" ? POWERSHELL_FIRST : "Switch it on in the shell that is open:", columns),
      ...(selection.shell === "powershell" ? POWERSHELL_ON : [SWITCH_ON[selection.shell]]).map(line => exampleLine(line, columns)),
      "", ...wrap(KEEP_HEAD, columns), ...KEEP_ON[selection.shell].map(line => exampleLine(line, columns)), ...(KEEP_NOTE[selection.shell] ? wrap(KEEP_NOTE[selection.shell]!, columns) : [])] : []),
    ...(example ? ["", "Example:", exampleLine(example, columns)] : []),
    ...(mine && params.some((x) => x.generated) ? ["", ...agentOptions(cmd, columns)] : []),
  ].join("\n");
}
