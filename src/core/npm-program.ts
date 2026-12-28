import { existsSync } from "node:fs";
import { dirname, isAbsolute, win32 } from "node:path";
import { runChild } from "./child.ts";
import { ERRORS } from "./codes.ts";
import { CliError } from "./errors.ts";
import { isNpmProgram } from "./output.ts";
import { VERSION } from "./version.ts";

/**
 * An agent's entry on Windows starts the program of npm's package by its path (output.ts mcpEntry), and so without npm's starter, which holds
 * the program to RightNow's signature before each start. So the starter looks at that very program once, in the moment in which the entry is
 * given: it checks the signature and starts it for its version alone. No good answer, no entry. The program does not check itself, since a
 * changed one would say what it likes.
 */
export async function heldToNpm(program: string = process.execPath, platform: string = process.platform, d: {
  there?: (path: string) => boolean; node?: () => string | null; run?: typeof runChild } = {}): Promise<void> {
  if (platform !== "win32" || !isNpmProgram(program)) return;
  const there = d.there ?? existsSync, scope = win32.join(program, "..", "..", ".."), starter = win32.join(scope, "cli", "bin", "rightnow.js");
  // The starter takes a program inside its own folder before the one beside it: that would be another one than the entry names.
  const other = win32.join(scope, "cli", "node_modules", "@rightnowai"), node = (d.node ?? nodeHere)();
  if (there(starter) && !there(other)) {
    if (node === null) {
      const { meaning, exit, say } = ERRORS.node_not_found;
      throw new CliError("node_not_found", meaning, exit, say);
    }
    const r = await (d.run ?? runChild)([node, starter, "--version"], { timeoutMs: 30_000 });
    if (r.code === 0 && r.out.trim() === `rightnow ${VERSION}`) return;
  }
  throw new CliError("refused", "npm's starter did not confirm this copy of rightnow, so no entry was given.", "refused",
    "Install it again with npm install -g rightnow-cli, then run this command again.", { retry: false });
}
/** Node by its full path out of PATH, and never one that lies in the folder this command runs in: a project could bring its own. */
const nodeHere = (): string | null => { const at = Bun.which("node"); return at !== null && isAbsolute(at) && dirname(at).toLowerCase() !== process.cwd().toLowerCase() ? at : null; };
