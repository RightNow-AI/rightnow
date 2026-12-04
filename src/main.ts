#!/usr/bin/env bun
import { COMMANDS, commandHelp, find, groupHelp, groupOf, helpResult, helpText } from "./commands.ts";
import { parse } from "./core/args.ts";
import { CliError, describeUnexpected, EXIT, usage } from "./core/errors.ts";
import { emit, emitError, processIo, type Result } from "./core/output.ts";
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
    return emitError(io, name, e instanceof CliError ? e : describeUnexpected(e));
  }
}

if (import.meta.main) {
  main(Bun.argv.slice(2)).then(
    (code) => process.exit(code),
    () => process.exit(EXIT.failed),
  );
}
