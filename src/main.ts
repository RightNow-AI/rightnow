#!/usr/bin/env bun
import { COMMANDS, commandHelp, find, groupHelp, groupOf, helpResult, helpText, MCP_CONFIG, MCP_SUMMARY, withUsage } from "./commands.ts";
import { parse } from "./core/args.ts";
import { CliError, describeUnexpected, EXIT, usage } from "./core/errors.ts";
import { emit, emitError, mcpEntry, processIo, type Result } from "./core/output.ts";
import { DETACHED_ENV } from "./kit/local.ts";
import { reportsSettled } from "./kit/report.ts";
import { VERSION } from "./core/version.ts";

/** Help for `rightnow help <words>`: everything, one command, or the commands under `kit` or `trace`. null when the words name none. */
function helpOf(words: readonly string[]): Result | null {
  if (words.length === 0) return helpResult(COMMANDS, helpText());
  const hit = find(words);
  if (hit && hit.used === words.length) return helpResult([hit.cmd], commandHelp(hit.cmd));
  const group = words.length === 1 ? groupOf(words[0]!) : [];
  return group.length ? helpResult(group, groupHelp(words[0]!)) : null;
}

/** Words that name no command. Under `kit` or `trace` the hint lists that word's commands. */
function notACommand(words: readonly string[]): CliError {
  const [head, second] = words;
  const group = groupOf(head ?? "");
  if (group.length === 0) return usage(`"${head}" is not a rightnow command.`, "Run `rightnow --help` for the list.");
  const list = group.map((c) => `rightnow ${c.words.join(" ")}`).join(", ");
  return usage(second === undefined ? `rightnow ${head} needs one more word.` : `"${second}" is not a ${head} command.`, `The ${head} commands: ${list}. Help on one: ${list.split(", ")[0]} --help`);
}

const NL = "\n";

export async function main(argv: readonly string[]): Promise<number> {
  const json = argv.includes("--json");
  const io = processIo(json);
  const first = argv.find((a) => !a.startsWith("-"));
  if (first === undefined) {
    if (argv.includes("--version")) return emit(io, { command: "version", data: { version: VERSION }, text: `rightnow ${VERSION}` });
    // `rightnow`, `rightnow --help` and `rightnow --json` are asked for help. Any other flag alone names no command.
    if (argv.every((a) => a === "--json" || a === "--help" || a === "-h")) return emit(io, helpResult(COMMANDS, helpText()));
    if (json) return emitError(io, "help", usage("Name a command.", "Run `rightnow --help` for the list."));
    io.out(helpText());
    return EXIT.usage;
  }
  if (first === "help") {
    const words = argv.filter((a) => !a.startsWith("-")).slice(1);
    const r = helpOf(words);
    return r ? emit(io, r) : emitError(io, "help", notACommand(words));
  }
  if (first === "mcp") {
    // The entry an agent's host takes, with this binary's own path: printed, never written into a host's settings.
    if (argv.includes("--config")) {
      const entry = mcpEntry();
      return emit(io, { command: "mcp", data: entry, text: JSON.stringify(entry) });
    }
    if (argv.includes("--help") || argv.includes("-h")) {
      const text = ["rightnow mcp [--config]", "", MCP_SUMMARY, "", "Flags:", `  --config  ${MCP_CONFIG}`].join(NL);
      return emit(io, { command: "mcp", data: { name: "mcp", summary: MCP_SUMMARY, flags: [{ name: "config", description: MCP_CONFIG }] }, text });
    }
    const { serve } = await import("./mcp.ts");
    return serve();
  }
  const words = argv.filter((a) => !a.startsWith("-"));
  const hit = find(words);
  if (!hit) {
    if (groupOf(first).length && (argv.includes("--help") || argv.includes("-h"))) return emit(io, helpOf([first])!);
    return emitError(io, first, notACommand(words));
  }
  const name = hit.cmd.words.join(" ");
  try {
    const parsed = parse(argv, new Set(["json", "help", ...(hit.cmd.booleans ?? [])]));
    parsed.flags.delete("json");
    if (parsed.flags.has("help")) return emit(io, helpResult([hit.cmd], commandHelp(hit.cmd)));
    return emit(io, await hit.cmd.run(parsed, io));
  } catch (e) {
    return emitError(io, name, e instanceof CliError ? withUsage(e, hit.cmd) : describeUnexpected(e));
  }
}


if (import.meta.main) {
  // The CLI a detached verify runs as (kit verify --detach) has no terminal to lose: a hangup does not stop it.
  if (process.env[DETACHED_ENV] === "1") process.on("SIGHUP", () => {});
  // A token refresh a kit report started is let finish before the process ends (kit/report.ts): its answer was already
  // printed, and the rotated refresh token is saved.
  const end = (code: number) => reportsSettled().then(() => process.exit(code));
  main(Bun.argv.slice(2)).then(end, () => end(EXIT.failed));
}
