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
import { COMMANDS } from "../src/commands.ts";
import type { Command, Param } from "../src/commands.ts";
import { ERRORS } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";
import { toolName } from "../src/mcp.ts";
import { VERSION } from "../src/core/version.ts";
import { agentPromptTemplate, PLACEHOLDERS } from "./agent-prompt.ts";
import { binaryName, DOWNLOAD_BASE, INSTALL_PS1_URL, INSTALL_URL, TARGETS } from "./targets.ts";

interface CatalogParam {
  name: string;
  type: Param["type"];
  required: boolean;
  positional: boolean;
  enum: string[] | null;
  description: string;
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
}

const MCP_SUMMARY = "Serve these commands as tools to a coding agent over MCP (stdio).";

function paramOf(p: Param): CatalogParam {
  return {
    name: p.name,
    type: p.type,
    required: p.required === true,
    positional: p.positional === true,
    enum: p.enum ? [...p.enum] : null,
    description: p.description,
  };
}

function commandOf(c: Command): CatalogCommand {
  return {
    name: c.words.join(" "),
    words: [...c.words],
    summary: c.summary,
    mcp_tool: toolName(c),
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
  params: [],
};

const exit_codes = Object.entries(EXIT)
  .map(([name, code]) => ({ code, name }))
  .sort((a, b) => a.code - b.code);

/** Every error code the CLI prints, with its exit code, what it means and what an agent does next (src/core/codes.ts). */
const errors: CatalogError[] = Object.entries(ERRORS).map(([code, e]) => ({ code, exit: EXIT[e.exit], meaning: e.meaning, next: e.next }));

const JSON_FLAG = [
  "--json prints exactly one JSON document on stdout: {ok, command, data, next} or {ok:false, command, error:{code, message, hint, exit, data}, next}.",
  "next, when there is one, lists the commands to run next: argv to run as it is, and tool and arguments for the MCP server.",
  "error.code is one of the codes in errors. error.data is there only for some codes, such as retry_after_s for rate_limited.",
  "Under --json, stderr carries zero or more JSON lines {event, ...} while a command runs: started and running (a kit step), download (kit pull and update) and recording (trace record). stdout holds the result only.",
].join(" ");

const base = {
  package: "@rightnowai/cli",
  bin: "rightnow",
  version: VERSION,
  // npm_live: the package is on npm (0.1.2 and its seven platform packages since 2026-12-04, each read back with
  // `npm view`; npm's binary is the signed release's own bytes). A new version reaches npm after its release files.
  install: { binary: `curl -fsSL ${INSTALL_URL} | sh`, powershell: `irm ${INSTALL_PS1_URL} | iex`, npm: "npm i -g @rightnowai/cli", npm_live: true },
  // Whether THIS version's files are published (0.1.0, 0.1.1, 0.1.2 and 0.1.3 were, all on 2026-12-04, each file read
  // back). The installer itself always works: it installs `latest` and checks SHA256SUMS against its pinned signature.
  downloads: {
    live: true,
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
 * docs/commands.json as an object. agent_prompt is the one prompt for a coding agent, built from the commands above,
 * with {run} and {model} for the page to fill in (agent_prompt_placeholders says what each takes).
 */
export function buildCatalog() {
  return { ...base, agent_prompt: agentPromptTemplate(base), agent_prompt_placeholders: PLACEHOLDERS };
}

export type Catalog = ReturnType<typeof buildCatalog>;

function cell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}

function paramRow(p: CatalogParam): string {
  const label = p.positional ? `<${p.name}>` : `--${p.name}`;
  const type = p.enum ? `${p.type} (${p.enum.join(", ")})` : p.type;
  return `| \`${label}\` | ${cell(type)} | ${p.required ? "yes" : "no"} | ${cell(p.description)} |`;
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
    ...(catalog.install.npm_live ? ["", "Or with npm:", "", "```sh", catalog.install.npm, "```"] : []),
    "",
    catalog.json_flag,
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
  return [head, ...catalog.commands.map(section), codes, prompt].join("\n\n") + "\n";
}

if (import.meta.main) {
  const catalog = buildCatalog();
  const docs = join(import.meta.dir, "..", "docs");
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, "commands.json"), JSON.stringify(catalog, null, 2) + "\n");
  writeFileSync(join(docs, "commands.md"), catalogMarkdown(catalog));
  console.log(`rightnow ${VERSION}: docs/commands.json and docs/commands.md (${catalog.commands.length} commands, ${catalog.errors.length} error codes)`);
}
