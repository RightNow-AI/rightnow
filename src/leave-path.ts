import { spawnSync } from "node:child_process";
import { accessSync, constants, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { childEnv } from "./core/child.ts";
import { homeFolder } from "./core/files.ts";
import { doEntry, look } from "./setup/entries.ts";

type Env = Record<string, string | undefined>;

/**
 * The PATH lines that match our installers, for `rightnow uninstall` (leave.ts). In a shared folder the same line
 * can have been there before the install, even when no other program is there today.
 *
 * - scripts/install.sh writes one line at the end of a file of bash or zsh, after the person's yes. Only that very line is taken
 *   away, as it stands there whole, and only while nothing else lies in the program's folder: another program there needs it too.
 * - scripts/install.ps1 puts the folder into the user's part of the PATH on Windows. Only that entry goes, and the rest of the
 *   value keeps every character and its kind.
 * - Any other line that names the folder is not ours: Ubuntu itself puts ~/.local/bin into each ~/.profile. It stays, and it is
 *   named, as the person's, only where it speaks of rightnow.
 */
export interface LineHere {
  path: string;
  /** Counted from 1, as an editor shows it. */
  line: number;
  text: string;
  /** exact: matches the installer. held: the same form, in a file or at a place that this program does not change. near: not from us. tab: it asks rightnow for the words of Tab. */
  is: "exact" | "held" | "near" | "tab";
}

const real = (path: string): string => { try { return realpathSync.native(path); } catch { return path; } };
const MOST = 1 << 20;
/** The lines of a file, byte by byte: a file of a shell can hold any bytes. Null: none is there, or it is no file to read. */
function linesOf(path: string): string[] | null {
  try { const st = statSync(path); return st.isFile() && st.size <= MOST ? readFileSync(path, "latin1").split("\n") : null; } catch { return null; }
}
const bytes = (text: string): string => Buffer.from(text, "utf8").toString("latin1");
const words = (text: string): string => Buffer.from(text, "latin1").toString("utf8");

/** Count a whole folder name below home, or below the root elsewhere. A link must not make a shared folder ours. */
export function rightnowFolder(dir: string, env: Env): boolean {
  const home = homeFolder(env);
  const named = (base: string, at: string): boolean => {
    const r = relative(base, at);
    const path = r === ".." || r.startsWith(".." + sep) || isAbsolute(r) ? relative(parse(at).root, at) : r;
    return path.split(sep).some(part => /^\.?rightnow$/i.test(part));
  };
  return named(home, dir) && named(real(home), real(dir));
}

/** The folder by the names that a line of the installer can hold: as it is, and as the home folder leads to it. */
function namesOf(dir: string, env: Env): { dirs: string[]; under: string | null } {
  const home = homeFolder(env), r = relative(real(home), real(dir)), inside = r !== "" && r !== ".." && !/^\.\.[\\/]/.test(r) && !isAbsolute(r);
  return { dirs: [...new Set([dir, real(dir), ...(inside ? [join(home, r)] : [])])], under: inside ? r.replaceAll("\\", "/") : null };
}
/** The two forms of scripts/install.sh, each a whole line. */
function forms(dir: string, env: Env): Set<string> {
  const { dirs, under } = namesOf(dir, env);
  return new Set([...(under !== null && /^[A-Za-z0-9/._-]+$/.test(under) ? [`export PATH="$HOME/${under}:$PATH"`] : []), ...dirs.map(d => `export PATH='${d.replaceAll("'", "'\\''")}':"$PATH"`)].map(bytes));
}
/** A line that names the folder for the PATH in any other way. A folder further down or beside it does not count. */
function names(line: string, dir: string, env: Env): boolean {
  if (/^\s*#/.test(line) || !/PATH|fish_add_path|^\s*path[+=]/.test(line)) return false;
  const { dirs, under } = namesOf(dir, env);
  return [...dirs, ...(under === null ? [] : ["$HOME", "${HOME}", "~"].map(h => `${h}/${under}`))].map(bytes)
    .some(d => line.split(d).slice(1).some(rest => /^\/?(?:[^A-Za-z0-9._/-]|$)/.test(rest)));
}
/** The installer writes at the end of a file, outside of everything. A line within a block, a command of several lines or a text is not where it wrote. */
function within(lines: readonly string[], i: number): boolean {
  const code = (l: string): boolean => l.trim() !== "" && !/^\s*#/.test(l);
  const before = lines.slice(0, i), last = before.filter(code).at(-1)?.trim() ?? "", next = lines.slice(i + 1).find(code)?.trim() ?? "";
  if (/(?:^|[\s;])(?:then|do|else)$|[{(|\\]$|&&$/.test(last) || before.at(-1)?.endsWith("\\") || /^(?:fi|done|esac|else|elif)\b|^(?:;;|[})])/.test(next)) return true;
  return before.some((l, at) => [...l.matchAll(/(?<!<)<<(?!<)-?\s*(["']?)([A-Za-z_][A-Za-z0-9_]*)\1/g)].some(m => !lines.slice(at + 1, i).some(x => x.trim() === m[2])));
}
const TAB = /\brightnow(?:\.exe)?["']?\s+completion\b/;

/** Each line of the person's shells that has to do with rightnow. It only reads. `dir`: the folder that our installer put the program into, or null where another tool did. */
export function shellLines(dir: string | null, env: Env): LineHere[] {
  const home = homeFolder(env), zsh = env.ZDOTDIR && isAbsolute(env.ZDOTDIR) && resolve(env.ZDOTDIR) !== resolve(home) ? [join(env.ZDOTDIR, ".zshrc")] : [];
  const written = [".bashrc", ".bash_profile", ".bash_login", ".profile", ".zshrc"].map(n => join(home, n));
  const read = [...written, ...[".zprofile", ".zshenv"].map(n => join(home, n)), ...zsh, join(env.XDG_CONFIG_HOME || join(home, ".config"), "fish", "config.fish")];
  const ours = dir === null ? new Set<string>() : forms(dir, env);
  return read.flatMap(path => {
    const lines = linesOf(path);
    return (lines ?? []).flatMap((l, i): LineHere[] => {
      const at = { path, line: i + 1, text: words(l) };
      if (ours.has(l) && written.includes(path)) return [{ ...at, is: mayWrite(path) && !within(lines!, i) ? "exact" : "held" }];
      if (dir !== null && names(l, dir, env)) return [{ ...at, is: "near" }];
      return !/^\s*#/.test(l) && TAB.test(l) ? [{ ...at, is: "tab" }] : [];
    });
  });
}
/** A plain file of this person's own that they can write, and no link: it can lead to a file that somebody keeps elsewhere. */
function mayWrite(path: string): boolean {
  try { accessSync(path, constants.W_OK); } catch { return false; }
  const seen = look(path, process.platform);
  return seen !== null && typeof seen !== "string";
}
/** Takes the line of our installer out of one file. Every other byte stays, and so do its rights. False: the file is as it was. */
export function takeLines(path: string, dir: string, env: Env): boolean {
  const seen = look(path, process.platform), ours = forms(dir, env);
  if (seen === null || typeof seen === "string" || !mayWrite(path)) return false;
  const lines = seen.text.split("\n"), raw = lines.map(bytes), kept = lines.filter((_, i) => !ours.has(raw[i]!) || within(raw, i));
  if (kept.length === lines.length) return true; // Somebody took it out in the meantime.
  return doEntry({ agent: "", path, state: "planned", change: "take", seen, after: kept.join("\n") }, process.platform) === null;
}

/** What else lies in the program's folder. A program there is found by the same line. Null: that cannot be told. */
export function besideProgram(path: string, ours: readonly string[]): string[] | null {
  const mine = new Set([path, ...ours].map(p => basename(p)));
  try { return readdirSync(dirname(path)).filter(n => !mine.has(n) && !/^(?:\.(?!rightnow\.previous)|desktop\.ini$|thumbs\.db$)/i.test(n)); }
  catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null; }
}

// Windows.

/** The user's own part of the PATH as Windows stores it: each %NAME% as it is written there, and the kind of the value. */
export interface StoredPath { value: string; kind: string }
export interface UserPath {
  /** Null: it does not read here, or none is stored. */
  read: () => StoredPath | null;
  /** Writes it only while it still is what was read, and with the same kind. False: nothing was changed. */
  write: (was: StoredPath, now: string) => boolean;
}
const KINDS = ["String", "ExpandString"];
const b64 = (text: string): string => Buffer.from(text, "utf16le").toString("base64");

/** Our folder's entry is the one that install.ps1 wrote: the folder as it is, in any case of letters. `now`: the value without it. `near`: the folder stands there in another form. */
export function withoutEntry(value: string, dir: string, env: Env): { now: string | null; near: boolean } {
  const all = value.split(";"), same = (e: string): boolean => e.toLowerCase() === dir.toLowerCase(), kept = all.filter(e => !same(e));
  const upper = Object.fromEntries(Object.entries(env).map(([k, v]) => [k.toUpperCase(), v]));
  const plain = (e: string): string => e.trim().replace(/^"(.*)"$/, "$1").replace(/%([^%]+)%/g, (all, name: string) => upper[name.toUpperCase()] ?? all).replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
  return { now: kept.length === all.length ? null : kept.join(";"), near: kept.some(e => plain(e) === plain(dir)) };
}

/** The key is opened in one line of its own, so that a test lays its own key there. */
export const OPEN_KEY = { read: "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $false)", write: "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)" } as const;
const VALUE = "$k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)";
const FROM = (name: string): string => `[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($env:${name}))`;
export const READ_PATH = `$ErrorActionPreference = 'Stop'; ${OPEN_KEY.read}; try { $v = ${VALUE}; if ($v -is [string]) { [Console]::Out.Write([string]$k.GetValueKind('Path') + ' ' + [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($v))) } } finally { $k.Dispose() }`;
/** New terminals hear of it as install.ps1 tells them: a name that was never set is taken away, and Windows says that the settings changed. */
export const ANNOUNCE = "[Environment]::SetEnvironmentVariable('RIGHTNOW_PATH_REFRESH', $null, 'User')";
export const WRITE_PATH = `$ErrorActionPreference = 'Stop'; $was = ${FROM("RIGHTNOW_PATH_WAS")}; $now = ${FROM("RIGHTNOW_PATH_NOW")}; $kind = $env:RIGHTNOW_PATH_KIND; ${OPEN_KEY.write}; try { ` +
  `$v = ${VALUE}; if (-not ($v -is [string]) -or -not [string]::Equals($v, $was, [StringComparison]::Ordinal) -or [string]$k.GetValueKind('Path') -ne $kind) { [Console]::Out.Write('changed'); exit 0 }; ` +
  `$k.SetValue('Path', $now, [Microsoft.Win32.RegistryValueKind]$kind); [Console]::Out.Write('done') } finally { $k.Dispose() }; try { ${ANNOUNCE} } catch { }`;
export const writeWords = (was: StoredPath, now: string): Record<string, string> => ({ RIGHTNOW_PATH_WAS: b64(was.value), RIGHTNOW_PATH_NOW: b64(now), RIGHTNOW_PATH_KIND: was.kind });
export function storedPath(said: string | null): StoredPath | null {
  const m = /^([A-Za-z]+)(?: ([A-Za-z0-9+/=]*))?$/.exec(said?.trim() ?? "");
  return m && KINDS.includes(m[1]!) ? { kind: m[1]!, value: Buffer.from(m[2] ?? "", "base64").toString("utf16le") } : null;
}
/** Windows' own PowerShell by its whole path, with no window. */
function powershell(script: string, more: Record<string, string> = {}): string | null {
  const at = join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0"), env = childEnv();
  // A newer PowerShell above this program can name modules that this one cannot load.
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PSMODULEPATH") delete env[key];
  const r = spawnSync(join(at, "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", env: { ...env, PSModulePath: join(at, "Modules"), ...more }, windowsHide: true, timeout: 30_000 });
  return r.status === 0 && typeof r.stdout === "string" ? r.stdout : null;
}
export const WINDOWS_PATH: UserPath = {
  read: () => storedPath(powershell(READ_PATH)),
  write: (was, now) => KINDS.includes(was.kind) && powershell(WRITE_PATH, writeWords(was, now))?.trim() === "done",
};
