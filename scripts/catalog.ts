/**
 * Writes docs/commands.json and docs/commands.md from the commands the CLI really has, so a page, a listing or an
 * agent reads the same words the terminal and the MCP server use. Run after adding or changing a command:
 *
 *   bun run scripts/catalog.ts
 *
 * Nothing here measures, grades or sends: it reads COMMANDS, ERRORS, EXIT and VERSION and writes two files. Importing it
 * writes nothing (tests/catalog.test.ts builds the catalog in memory): the files are written only when it is run.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS, MCP_CONFIG, MCP_SUMMARY } from "../src/commands.ts";
import type { Command, Param } from "../src/commands.ts";
import { ERRORS, retrySafe, type ErrorCode } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";
import { toolName } from "../src/mcp.ts";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE, PYPI_LIVE_FROM, PYPI_PACKAGE, npmChannel } from "../src/core/packages.ts";
import { VERSION } from "../src/core/version.ts";
import { compareVersions } from "./bump.ts";
import { agentContinuePromptTemplate, agentPromptTemplate, agentReviewPromptTemplate, PLACEHOLDERS } from "./agent-prompt.ts";
import { GUIDE, GUIDE_URL, START_PROMPT } from "../src/agent/text.ts";
import { HUMAN_ACTIONS, MCP_CALL_WAIT_S } from "../src/core/output.ts";
import { binaryName, DOWNLOAD_BASE, INSTALL_PS1_URL, INSTALL_URL, TARGETS } from "./targets.ts";

interface CatalogParam {
  name: string;
  type: Param["type"];
  required: boolean;
  positional: boolean;
  enum: string[] | null;
  description: string;
  /** Its name in an MCP tool call, only when that is not `name`. */
  mcp_name?: string;
}

interface CatalogCommand {
  name: string;
  words: string[];
  summary: string;
  mcp_tool: string | null;
  read_only: boolean;
  changes_machine: boolean;
  params: CatalogParam[];
}

interface CatalogError {
  code: string;
  exit: number;
  meaning: string;
  next: string;
  /** Running the same command again, unchanged, can help with no step by a person. */
  retry_safe: boolean;
}


function paramOf(p: Param): CatalogParam {
  return {
    name: p.name,
    type: p.type,
    required: p.required === true,
    positional: p.positional === true,
    enum: p.enum ? [...p.enum] : null,
    description: p.description,
    ...(p.tool ? { mcp_name: p.tool } : {}),
  };
}

function commandOf(c: Command): CatalogCommand {
  return {
    name: c.words.join(" "),
    words: [...c.words],
    summary: c.summary,
    // A command that runs only in the person's own terminal (setup agent) is no tool the server serves: none is named.
    mcp_tool: c.shellOnly ? null : toolName(c),
    read_only: c.readOnly,
    changes_machine: c.changesMachine === true,
    params: c.params.map(paramOf),
  };
}

const mcp: CatalogCommand = {
  name: "mcp",
  words: ["mcp"],
  summary: MCP_SUMMARY,
  mcp_tool: null,
  read_only: true,
  changes_machine: false,
  params: [{ name: "config", type: "boolean", required: false, positional: false, enum: null, description: MCP_CONFIG }],
};

const exit_codes = Object.entries(EXIT)
  .map(([name, code]) => ({ code, name }))
  .sort((a, b) => a.code - b.code);

/** Every error code the CLI prints, with its exit code, what it means and what an agent does next (src/core/codes.ts). */
const errors: CatalogError[] = Object.entries(ERRORS).map(([code, e]) => ({ code, exit: EXIT[e.exit], meaning: e.meaning, next: e.next, retry_safe: retrySafe(code as ErrorCode) }));

const EXIT_MEANINGS: Record<number, string> = {
  [EXIT.ok]: "it worked.",
  [EXIT.failed]: "it did not work, and the error says why.",
  [EXIT.usage]: "the command, a flag or a value is wrong.",
  [EXIT.refused]: "RightNow or the kit refused it, or a run ended with no gain.",
  [EXIT.auth]: "sign in first, or the sign-in was turned down.",
  [EXIT.not_found]: "not found, or not in your workspace.",
  [EXIT.payment]: "a payment is needed, and only the person makes it.",
  [EXIT.network]: "RightNow could not be reached, or a wait reached its time limit.",
  [EXIT.machine]: "a step on this machine failed (a kit step, the GPU, the engine).",
  [EXIT.ended]: "the run ended before a result, with nothing failed: it was not paid in time, or it was withdrawn, declined, stopped or cancelled. Or RightNow says nothing moves on it any more and the run read does not say how it ended (data.outcome still).",
  [EXIT.stopped]: "stopped from outside with Ctrl-C while it followed or waited, never the run itself.",
};

const JSON_FLAG = [
  "--json prints exactly one JSON document on stdout: {ok, command, data, human, next} or {ok:false, command, error:{code, message, hint, exit, retry_safe, data}, human, next}.",
  `human, when there is one, is a step only the person takes: action (${HUMAN_ACTIONS.join(", ")}), link (a page on https://www.rightnowai.co), code (a sign-in code, only for approve_terminal) and wait_command (the command the agent runs next to wait for it). Show the person the link and the code. Never take the step for them. A pay block's wait_command is always the one wait line, rightnow run RUN --wait --until done --json (with the same --timeout when the wait that returned it had one, and over MCP only a timeout past ${MCP_CALL_WAIT_S} s), and the wait in next beside it is the same line. A free_gpus block's wait_command is the same deploy line that met it: run it again only once the person says what serves on those GPUs is stopped, never in a loop.`,
  "next, when there is one, lists the commands to run next: argv to run as it is, and tool and arguments for the MCP server. Read human first, then error, then next.",
  "error.code is one of the codes in errors. error.retry_safe is true when running the same command again, unchanged, can help with no step by the person. error.data is there only for some codes, such as retry_after_s for rate_limited.",
  "Under --json, stderr carries zero or more JSON lines {event, ...} while a command runs: started and running (a kit step), download and download_stalled (kit pull and update), recording and record_full (trace record, once it holds the most one trace takes), watching (trace metrics), bench_load (bench), sign_in_waits (login), run_move (run --watch), run_waits_on_person (run --watch, and run --wait once at its start when the run already waits on the person), run_log and run_restarted (logs --follow), and reconnecting and reconnected (logs --follow and run --watch, while RightNow is lost and once it answers again). stdout holds the result only.",
  "The exit code is 0 when ok is true, with these exceptions: rightnow run --wait --until done exits by data.outcome, 0 for kit_ready or verified, 3 for no_gain, 1 for failed, 9 for ended (it was not paid in time, or it was withdrawn, declined, stopped or cancelled) or still (RightNow says nothing moves on it any more and the run read does not say how it ended), 6 for payment, 7 for timeout and 130 for stopped, and ok stays true. rightnow run --watch exits 0 when its kit is ready or verified, 3 when it ends with no gain, 1 when it fails and 9 when it ended before a result. rightnow deploy exits 3 when data.state is not_verified (the verify did not pass on this machine), and ok stays true. rightnow kit verify, also with --last, exits 3 when the result does not count as verified on this machine (its next then lists no rightnow_kit_serve), and ok stays true. rightnow withdraw exits 3 when the person answers no to the question in their own terminal, with data.withdrawn false, and ok stays true. rightnow stop never stops a run: it asks nothing, sends nothing and ends with end_needs_person and the run page, where only the person stops it. And run --watch, run --wait or logs --follow stopped with Ctrl-C (never the run) exits 130 (stopped) after its one document, with data.following false or data.stopped true, and a wait until done with data.outcome stopped.",
  "In a coding agent's shell (AI_AGENT or CLAUDECODE=1 set) every command answers as if --json were given (the bare --version stays one text line, which the installers read). --human prints the text instead.",
].join(" ");

// PyPI's rightnow-cli holds an older product's release, 1.0.0. pip, pipx and uv install the highest version, so a PyPI
// install line is shown only once PyPI carries ours (PYPI_LIVE_FROM), and never below 2.0.0, the first version the
// registries take: before that, `pipx install rightnow-cli` would install the older release.
export const PYPI_FIRST_VERSION = "2.0.0";
/** Whether PyPI is a channel of this version: a PyPI name is set, and PyPI carries ours from a version at or below it. */
export const pypiChannel = (version: string, liveFrom: string | null = PYPI_LIVE_FROM): boolean =>
  PYPI_PACKAGE !== null && liveFrom !== null && compareVersions(liveFrom, PYPI_FIRST_VERSION) >= 0 && compareVersions(version, liveFrom) >= 0;
const pypiLines = pypiChannel(VERSION);
// npm holds packages from before 2.0.0, so its line is drawn only once npm serves ours (NPM_LIVE_FROM).
const npmLines = npmChannel(VERSION);

const base = {
  // null while npm serves no release of ours, so no prompt or page names an npm package it cannot install.
  package: npmLines ? NPM_PLAIN_PACKAGE : null,
  // pypi is null for a version PyPI cannot serve (above), so no page or agent names that project for it.
  // npm is the name the install line prints; npm_scoped is the same command under its scoped name.
  packages: { npm: NPM_PLAIN_PACKAGE, npm_scoped: NPM_PACKAGE, pypi: pypiLines ? PYPI_PACKAGE : null },
  bin: "rightnow",
  version: VERSION,
  // A version's lines go out with its release: the website copies the catalog only after the release's files, npm and
  // PyPI are all published and tested.
  install: {
    binary: `curl -fsSL ${INSTALL_URL} | sh`,
    powershell: `irm ${INSTALL_PS1_URL} | iex`,
    npm: npmLines ? `npm i -g ${NPM_PLAIN_PACKAGE}` : null,
    uv: pypiLines ? `uv tool install ${PYPI_PACKAGE}` : null,
    pipx: pypiLines ? `pipx install ${PYPI_PACKAGE}` : null,
  },
  downloads: {
    installer: INSTALL_URL,
    installer_powershell: INSTALL_PS1_URL,
    base: `${DOWNLOAD_BASE}/${VERSION}/`,
    sums: `${DOWNLOAD_BASE}/${VERSION}/SHA256SUMS`,
    signature: `${DOWNLOAD_BASE}/${VERSION}/SHA256SUMS.sig`,
    platforms: Object.keys(TARGETS).map((p) => ({ platform: p, file: binaryName(p), url: `${DOWNLOAD_BASE}/${VERSION}/${binaryName(p)}`, kit_steps: p.startsWith("linux") })),
  },
  mcp: { command: "rightnow", args: ["mcp"] },
  json_flag: JSON_FLAG,
  exit_codes,
  errors,
  commands: [...COMMANDS.map(commandOf), mcp],
};

/**
 * docs/commands.json as an object. agent_prompt is the prompt that deploys one run's kit, built from the commands above,
 * with {run} and {model} for the page to fill in (agent_prompt_placeholders says what each takes). agent_start_prompt
 * and agent_guide are the prompt a person pastes to start an optimization and the guide it reads at agent_guide_url:
 * the same texts `rightnow guide` prints (src/agent/), so a page copies them and types none of it again.
 */
export function buildCatalog() {
  return {
    ...base,
    agent_prompt: agentPromptTemplate(base),
    agent_review_prompt: agentReviewPromptTemplate(base),
    agent_continue_prompt: agentContinuePromptTemplate(base),
    agent_prompt_placeholders: PLACEHOLDERS,
    agent_start_prompt: START_PROMPT,
    agent_guide: GUIDE,
    agent_guide_url: GUIDE_URL,
  };
}

export type Catalog = ReturnType<typeof buildCatalog>;

function cell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}

function paramRow(p: CatalogParam): string {
  const label = p.positional ? `<${p.name}>` : `--${p.name}`;
  const type = p.enum ? `${p.type} (${p.enum.join(", ")})` : p.type;
  const mcp = p.mcp_name ? ` Over MCP: \`${p.mcp_name}\`.` : "";
  return `| \`${label}\` | ${cell(type)} | ${p.required ? "yes" : "no"} | ${cell(p.description + mcp)} |`;
}

function section(c: CatalogCommand): string {
  return [
    `## rightnow ${c.name}`,
    "",
    c.summary,
    "",
    ...(c.params.length
      ? [
          "| param | type | required | description |",
          "| --- | --- | --- | --- |",
          ...c.params.map(paramRow),
        ]
      : ["No parameters."]),
    "",
    `MCP tool: ${c.mcp_tool ? `\`${c.mcp_tool}\`` : "none"}, read-only: ${c.read_only ? "yes" : "no"}, changes the machine: ${c.changes_machine ? "yes" : "no"}`,
  ].join("\n");
}

function errorRow(e: CatalogError): string {
  return `| \`${e.code}\` | ${e.exit} | ${cell(e.meaning)} | ${cell(e.next)} |`;
}

/** docs/commands.md: the install lines, every command, the error codes and the agent prompt. */
export function catalogMarkdown(catalog: Catalog): string {
  const head = [
    "# rightnow commands (generated by scripts/catalog.ts)",
    "",
    "Install the standalone binary (the installer checks the release's signature before it installs anything):",
    "",
    "```sh",
    catalog.install.binary,
    "```",
    "",
    "On Windows, in PowerShell (no Git Bash needed):",
    "",
    "```powershell",
    catalog.install.powershell,
    "```",
    ...(catalog.install.uv && catalog.install.pipx ? ["", "In a Python environment or a GPU container:", "", "```sh", catalog.install.uv, catalog.install.pipx, "```"] : []),
    ...(catalog.install.npm ? ["", "With npm (Node 18 or newer):", "", "```sh", catalog.install.npm, "```"] : []),
    "",
    catalog.json_flag,
  ].join("\n");
  const exits = [
    "## Exit codes",
    "",
    "| code | name | what it means |",
    "| --- | --- | --- |",
    ...exit_codes.map(({ code, name }) => `| ${code} | \`${name}\` | ${EXIT_MEANINGS[code] ?? ""} |`),
  ].join("\n");
  const codes = [
    "## Error codes",
    "",
    "| code | exit | means | next |",
    "| --- | --- | --- | --- |",
    ...catalog.errors.map(errorRow),
  ].join("\n");
  const prompt = [
    "## The prompt for a coding agent",
    "",
    "The page that shows it puts the run's id for {run} and its model for {model}.",
    "",
    "```text",
    catalog.agent_prompt,
    "```",
  ].join("\n");
  const start = [
    "## The prompt that starts an optimization",
    "",
    `It sends the agent to the guide at ${catalog.agent_guide_url}. \`rightnow guide\` prints the prompt. With --json it gives both, and docs/commands.json carries them as agent_start_prompt and agent_guide.`,
    "",
    "```text",
    catalog.agent_start_prompt.trimEnd(),
    "```",
  ].join("\n");
  return [head, exits, ...catalog.commands.map(section), codes, prompt, start].join("\n\n") + "\n";
}

if (import.meta.main) {
  const catalog = buildCatalog();
  const docs = join(import.meta.dir, "..", "docs");
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, "commands.json"), JSON.stringify(catalog, null, 2) + "\n");
  writeFileSync(join(docs, "commands.md"), catalogMarkdown(catalog));
  console.log(`rightnow ${VERSION}: docs/commands.json and docs/commands.md (${catalog.commands.length} commands, ${catalog.errors.length} error codes)`);
}
