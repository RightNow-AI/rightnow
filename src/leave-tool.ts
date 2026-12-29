import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { homeFolder } from "./core/files.ts";
import { commandLine, lineShell, psQuote, shellQuote } from "./core/output.ts";

type Env = Record<string, string | undefined>;
/** The name in our wheels: what is installed goes by it, also if PyPI is no channel of ours one day. */
const PACKAGE = "rightnow-cli";

/**
 * Which tool of Python put this program here, for `rightnow uninstall` (leave.ts): each one leaves its own note beside what it
 * installs. Without such a note nothing is guessed, and the person gets the line of each.
 */
export const EACH_TOOL: readonly string[] = [`uv tool uninstall ${PACKAGE}`, `pipx uninstall ${PACKAGE}`, `pip uninstall ${PACKAGE}`];

const text = (path: string): string | null => { try { const st = statSync(path); return st.isFile() && st.size <= 1 << 20 ? readFileSync(path, "utf8") : null; } catch { return null; } };
const names = (dir: string): string[] => { try { return readdirSync(dir); } catch { return []; } };
const size = (path: string): number | null => { try { const st = lstatSync(path); return st.isFile() ? st.size : null; } catch { return null; } };

/** `line` takes the program away, `upgrade` puts a newer version in its place. */
export interface ToolLine { tool: string; line: string; upgrade: string; beforeUpgrade?: string }
export function toolLine(path: string, platform: string, env: Env): ToolLine | null {
  const win = platform === "win32", shell = lineShell(platform, env), scripts = dirname(path), around = dirname(scripts), name = basename(path);
  // On Windows an open program stops the upgrade half way, and uv then takes the old copy for the new one.
  const uv = { tool: "uv", line: EACH_TOOL[0]!, upgrade: win ? `uv tool install ${PACKAGE}@latest` : `uv tool upgrade ${PACKAGE}`,
    ...(win && { beforeUpgrade: "Close the agents that use rightnow first." }) };
  const pipx = { tool: "pipx", line: EACH_TOOL[1]!, upgrade: `pipx upgrade ${PACKAGE}` };
  const same = (at: string): string => win ? at.toLowerCase() : at;
  const has = (note: string | null): boolean => note !== null && note.includes(PACKAGE);
  // The program lies in the tool's own folder for this package.
  if (basename(around) === PACKAGE && has(text(join(around, "uv-receipt.toml")))) return uv;
  if (basename(around) === PACKAGE && has(text(join(around, "pipx_metadata.json")))) return pipx;
  // On Windows both put a copy into a folder of the PATH, and the tool's own folder holds the same program.
  if (win) {
    const home = homeFolder(env, platform), full = (at: string | undefined): string[] => at && isAbsolute(at) ? [at] : [], mine = size(path);
    const from = (at: string, note: string): boolean => has(text(join(at, PACKAGE, note))) && mine !== null && size(join(at, PACKAGE, "Scripts", name)) === mine;
    const uvs = [...full(env.UV_TOOL_DIR), ...full(env.APPDATA).map(a => join(a, "uv", "tools"))];
    const pipxs = [...full(env.PIPX_HOME), join(home, "pipx"), ...full(env.LOCALAPPDATA).flatMap(a => [join(a, "pipx", "pipx"), join(a, "pipx")]), join(home, ".local", "pipx")].map(at => join(at, "venvs"));
    const [a, b] = [uvs.some(at => from(at, "uv-receipt.toml")), pipxs.some(at => from(at, "pipx_metadata.json"))];
    if (a !== b) return a ? uv : pipx;
    if (a && b) return null;
  }
  // pip, or uv in its place, notes itself beside the package of the Python that this folder of programs belongs to.
  const libs = win ? [join(around, "Lib", "site-packages"), join(around, "site-packages")]
    : ["lib", "lib64"].flatMap(l => names(join(around, l)).filter(n => /^python(?:3(?:\.[0-9]+)?)?$/.test(n)).flatMap(n => ["site-packages", "dist-packages"].map(p => join(around, l, n, p))));
  // lib64 is often a link to lib: one place, and one note.
  const found = new Map<string, string>();
  for (const lib of libs) for (const info of names(lib).filter(n => /^rightnow_cli-[0-9][0-9A-Za-z.+!_-]*\.dist-info$/.test(n))) {
    // The package's own list of files names this very program, seen from the folder of the packages.
    const files = text(join(lib, info, "RECORD"))?.split(/\r?\n/).map(l => l.replace(/,[^,]*,[^,]*$/, "").replace(/^"(.*)"$/, "$1")) ?? [];
    if (files.some(f => basename(f.replaceAll("\\", "/")) === name && same(resolve(lib, f)) === same(resolve(path)))) found.set(realpathSync(lib), text(join(lib, info, "INSTALLER"))?.trim() ?? "");
  }
  if (found.size !== 1) return null;
  const [lib, by] = [...found][0]!, version = basename(dirname(lib));
  const python = (win ? [join(scripts, "python.exe"), join(around, "python.exe")] : [join(scripts, version), join(scripts, "python3"), join(scripts, "python")]).find(at => { try { return statSync(at).isFile(); } catch { return false; } });
  if (by === "pip") return { tool: "pip", line: python ? commandLine([python, "-m", "pip", "uninstall", PACKAGE], shell) : EACH_TOOL[2]!, upgrade: commandLine([...(python ? [python, "-m", "pip"] : ["pip"]), "install", "--upgrade", PACKAGE], shell) };
  if (by === "uv") return { tool: "uv", line: python ? commandLine(["uv", "pip", "uninstall", "--python", python, PACKAGE], shell) : `uv pip uninstall ${PACKAGE}`,
    upgrade: commandLine(["uv", "pip", "install", "--upgrade", ...(python ? ["--python", python] : []), PACKAGE], shell) };
  return null;
}

const NOTICES = "THIRD-PARTY-NOTICES.txt";
/** The notices that our installers put beside the program, known by their own first lines as the installers know them. */
function ourNotices(path: string): boolean {
  try {
    if (!lstatSync(path).isFile()) return false;
    const [title, blank, first] = readFileSync(path, "utf8").slice(0, 4000).split(/\r?\n/);
    return /^rightnow [0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.+-]+)?: third-party notices$/.test(title ?? "") && blank === "" && (first ?? "").startsWith("The rightnow binary has no runtime dependencies of its own.");
  } catch { return false; }
}
export const noticesBeside = (path: string): string[] => [NOTICES, `rightnow-${NOTICES}`].map(n => join(dirname(path), n)).filter(ourNotices);

/** A line for the shell of this computer, as client.ts installExample makes it. */
export interface PlainLine { line: string; shell?: string; npm?: true }
/** `by`: what put this copy here. `installer`: the line puts the new version in its place. Null: nobody can tell. */
export interface UpgradeLine extends PlainLine { by: string | null; beforeUpgrade?: string }
/**
 * The line that renews this very copy, for `rightnow upgrade` and for a version that RightNow no longer answers. `plain` puts
 * one where our installer or npm puts it by itself. A copy of uv, pipx or pip takes that tool's own line, and one in a folder
 * that the person named takes that folder along.
 */
export function upgradeLine(plain: PlainLine, started: string, platform: string, env: Env): UpgradeLine {
  if (plain.npm) return { ...plain, by: "npm" };
  // The file itself, also where it was started by a link to it.
  const real = (at: string): string => { try { return realpathSync(at); } catch { return at; } }, path = real(started);
  if (!/^rightnow(?:\.exe)?$/i.test(basename(path))) return { ...plain, by: null };
  const tool = toolLine(path, platform, env), dir = dirname(path), win = platform === "win32", powershell = plain.shell === "PowerShell";
  if (tool) return { line: tool.upgrade, ...(plain.shell && { shell: plain.shell }), by: tool.tool, ...(tool.beforeUpgrade && { beforeUpgrade: tool.beforeUpgrade }) };
  // A name that a screen cannot show is in no line.
  if (!noticesBeside(path).length || size(path) === null || /[\p{C}\p{Zl}\p{Zp}]/u.test(dir)) return { ...plain, by: null };
  // Both installers read this name first. In Git Bash the home folder is the one that its HOME says.
  const usual = env.RIGHTNOW_INSTALL_DIR || join(win && !powershell && env.HOME ? env.HOME : homeFolder(env, platform), ".local", "bin"), same = (at: string): string => win ? real(resolve(at)).toLowerCase() : real(resolve(at));
  if (isAbsolute(usual) && same(usual) === same(dir)) return { ...plain, by: "installer" };
  return { ...plain, line: powershell ? `& ([scriptblock]::Create((irm ${plain.line.split(" ")[1]}))) -InstallDir ${psQuote(dir)}` : `${plain.line} -s -- --install-dir ${shellQuote(win ? dir.replaceAll("\\", "/") : dir)}`, by: "installer" };
}
