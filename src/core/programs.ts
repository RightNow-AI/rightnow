import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { posix, win32 } from "node:path";

/**
 * Which programs of this computer rightnow starts by itself. It finds each helper by its name in the system's own
 * folders, whatever else stands in PATH (systemProgram), and gives it a PATH of those folders alone (systemPath). What
 * else is on PATH is the person's: it is started where their own command asks for it, and read as files everywhere else.
 *
 * A folder is the system's by facts and not by a list of makers: where the system lays its programs, or a folder of PATH
 * that only the owner of the whole disk can change, with every folder above it. So a cluster's modules count as they are.
 */
type Env = Readonly<Record<string, string | undefined>>;

/** What a path is on this disk. A test stands in for it, and so tries another system's forms. */
export interface Disk {
  /** With every link followed, or null where nothing is. */
  real(path: string): string | null;
  /** Whose it is, and who may change it. */
  owner(path: string): { uid: number; gid: number; mode: number } | null;
  /** A file that this user can start. */
  program(path: string): boolean;
  there(path: string): boolean;
}
export interface Look {
  env?: Env; platform?: string; cwd?: string; disk?: Disk;
  /** This user's number and home as the system names them. The environment does not decide either. */
  uid?: number | null; home?: string | null;
  /** More places for this one program, behind PATH. */
  also?: readonly string[];
}

const attempt = <T>(read: () => T): T | null => { try { return read(); } catch { return null; } };
const local: Disk = {
  real: path => attempt(() => realpathSync.native(path)),
  owner: path => attempt(() => statSync(path)),
  program: path => attempt(() => { accessSync(path, constants.X_OK); return statSync(path).isFile(); }) ?? false,
  there: existsSync,
};

/** Where systems lay their programs, and Homebrew and ROCm theirs. Searched behind PATH. */
const UNIX = ["/usr/local/sbin", "/usr/local/bin", "/usr/sbin", "/usr/bin", "/sbin", "/bin"];
const MORE: Readonly<Record<string, readonly string[]>> = { darwin: ["/opt/homebrew/bin"], linux: ["/run/current-system/sw/bin", "/run/current-system/profile/bin", "/opt/rocm/bin"] };
/** The same, for a folder that PATH names: a ROCm with its version in its name, and what Windows shares with a Linux in it. */
const NAMED = [/^\/opt\/rocm[\w.-]*\/bin$/, /^\/usr\/lib\/wsl\/lib$/, /^\/mnt\/[a-z]\/windows(?:\/system32(?:\/windowspowershell\/v1\.0)?)?$/i];
/** Under these a system lays programs of its own. They decide only for the user who owns everything. */
const ROOTS_LAY = ["/opt", "/usr"];

interface Here { env: Env; windows: boolean; platform: string; path: typeof posix; disk: Disk; uid: number | null; projects: string[] }

const same = (h: Here, p: string): string => h.windows || h.platform === "darwin" ? h.path.resolve(p).toLowerCase() : h.path.resolve(p);
const inside = (h: Here, file: string, folder: string): boolean => {
  const way = h.path.relative(same(h, folder), same(h, file));
  return way === "" || (way !== ".." && !way.startsWith(".." + h.path.sep) && !h.path.isAbsolute(way));
};
const variable = (env: Env, name: string): string => env[name] ?? env[Object.keys(env).find(k => k.toUpperCase() === name.toUpperCase()) ?? ""] ?? "";
const pathOf = (h: Here): string => h.windows ? variable(h.env, "PATH") : h.env.PATH ?? "/usr/bin:/bin";

/** The folder of Windows itself: right on a drive and by its own name, as every Windows lies. */
export const windowsFolder = (env: Env = process.env): string => { const said = variable(env, "SystemRoot"); return /^[a-z]:\\win(?:dows|nt)[\w.]*\\?$/i.test(said) ? said.replace(/\\$/, "") : "C:\\Windows"; };
const programFiles = (env: Env): string[] => [...new Set(["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"].map(name => variable(env, name)).filter(at => /^[a-z]:\\Program Files(?: \([^\\/:()]+\))?\\?$/i.test(at)))];

function usual(h: Here): string[] {
  if (!h.windows) return [...UNIX, ...MORE[h.platform] ?? []];
  const at = windowsFolder(h.env);
  // An older driver of NVIDIA keeps its tool in a folder of its own.
  return [win32.join(at, "System32"), at, ...programFiles(h.env).map(f => win32.join(f, "NVIDIA Corporation", "NVSMI"))];
}
const laidBySystem = (h: Here, folder: string): boolean => usual(h).some(f => same(h, f) === same(h, folder)) || (!h.windows && NAMED.some(r => r.test(posix.resolve(folder))));

/** The folder that somebody works in: the outermost repository around the current folder, or that folder. None where it holds the system's own folders, or is their home. */
function projectsAt(h: Here, cwd: string | null, home: string | null): string[] {
  const at = cwd === null ? null : h.disk.real(cwd) ?? cwd;
  if (at === null || !h.path.isAbsolute(at)) return [];
  const theirs = home === null ? null : h.disk.real(home) ?? home;
  const none = (folder: string) => usual(h).some(f => inside(h, f, folder)) || (theirs !== null && same(h, theirs) === same(h, folder));
  let found = none(at) ? null : at;
  for (let up = at; h.path.dirname(up) !== up; up = h.path.dirname(up)) if (h.disk.there(h.path.join(up, ".git")) && !none(up)) found = up;
  return found === null ? [] : [found];
}

function here(look: Look): Here {
  const platform = look.platform ?? process.platform, windows = platform === "win32";
  const h: Here = { env: look.env ?? process.env, windows, platform, path: windows ? win32 : posix, disk: look.disk ?? local, uid: look.uid !== undefined ? look.uid : process.getuid?.() ?? null, projects: [] };
  h.projects = projectsAt(h, look.cwd ?? attempt(() => process.cwd()), look.home !== undefined ? look.home : attempt(() => userInfo().homedir));
  return h;
}
const inProject = (h: Here, file: string): boolean => h.projects.some(p => inside(h, file, p));

/** Only the owner of the whole disk can change this folder and every one above it, and none of them is a repository. */
function onlySystemChanges(h: Here, folder: string): boolean {
  const owner = h.disk.owner("/")?.uid;
  if (owner === undefined || h.uid === null) return false;
  if (owner === h.uid) {
    // Whoever owns everything owns their own work too. So it has to lie where a system lays programs, and not beside the current folder there.
    const root = ROOTS_LAY.find(r => folder.startsWith(r + "/")), first = (at: string) => at.slice(root!.length + 1).split("/")[0];
    if (root === undefined || h.projects.some(p => p.startsWith(root + "/") && first(p) === first(folder))) return false;
  }
  for (let up = folder; ; up = posix.dirname(up)) {
    const s = h.disk.owner(up);
    if (s === null || s.uid !== owner || (s.mode & 0o002) !== 0 || ((s.mode & 0o020) !== 0 && s.gid !== 0) || (up !== "/" && h.disk.there(posix.join(up, ".git")))) return false;
    if (up === "/") return true;
  }
}

/** The folder as a program is started from it, or null where it is not the system's own. */
function systemFolder(h: Here, folder: string): string | null {
  if (!h.path.isAbsolute(folder) || (h.windows && !/^[a-z]:[\\/]/i.test(folder))) return null;
  const real = h.disk.real(folder);
  if (real === null) return null;
  if (laidBySystem(h, real)) return real;
  if (inProject(h, real)) return null;
  if (laidBySystem(h, folder)) return folder;
  return (h.windows ? programFiles(h.env).some(f => inside(h, real, f)) : onlySystemChanges(h, real)) ? real : null;
}
/** The program, unless what it leads to lies in the project. */
function programIn(h: Here, folder: string, name: string): string | null {
  const file = h.path.join(folder, h.windows && !/\.exe$/i.test(name) ? `${name}.exe` : name);
  if (!h.disk.program(file)) return null;
  const real = h.disk.real(file);
  return real !== null && (laidBySystem(h, h.path.dirname(real)) || !inProject(h, real)) ? file : null;
}
const folders = (h: Here, also: readonly string[] = []): string[] => [...new Set([...pathOf(h).split(h.path.delimiter), ...usual(h), ...also])].filter(Boolean);

/**
 * THE ONE LOOK for a helper that rightnow starts by itself: the page's opener, the maker's tool of a GPU, what reads this
 * system. The program by its whole path in one of the system's own folders, or null: then it is not here.
 */
export function systemProgram(name: string, look: Look = {}): string | null {
  if (!/^[\w.+-]+$/.test(name)) return null;
  const h = here(look);
  for (const folder of folders(h, look.also)) {
    const at = systemFolder(h, folder), file = at === null ? null : programIn(h, at, name);
    if (file !== null) return file;
  }
  return null;
}
/** PATH for what is started by itself: the system's own folders, in the order that PATH has them. */
export function systemPath(look: Look = {}): string {
  const h = here(look);
  return [...new Set(folders(h, look.also).map(f => systemFolder(h, f)).filter(f => f !== null))].join(h.path.delimiter);
}
/** Whether this file, by its whole path, is a program in the system's own folders. */
export function isSystemProgram(file: string, look: Look = {}): boolean {
  const h = here(look), at = h.path.isAbsolute(file) ? systemFolder(h, h.path.dirname(file)) : null;
  return at !== null && programIn(h, at, h.path.basename(file)) !== null;
}
/** The folder that such a program is started in, so that it looks for nothing in the current one. */
export const systemHome = (look: Look = {}): string => { const platform = look.platform ?? process.platform; return platform === "win32" ? win32.join(windowsFolder(look.env ?? process.env), "System32") : "/"; };

/** What a shell here starts by this name: the first on PATH, whoever laid it there. `system`: it lies in the system's own folders. */
export function firstOnPath(name: string, look: Look = {}): { file: string; system: boolean } | null {
  const h = here(look), cwd = look.cwd ?? attempt(() => process.cwd());
  for (const folder of pathOf(h).split(h.path.delimiter)) {
    if (folder === "" || (!h.path.isAbsolute(folder) && cwd === null)) continue;
    for (const ending of h.windows ? [".exe", ".cmd", ".bat"] : [""]) {
      const file = h.path.join(h.path.isAbsolute(folder) ? folder : h.path.resolve(cwd!, folder), name + ending);
      if (h.disk.program(file)) return { file, system: h.path.isAbsolute(folder) && isSystemProgram(file, look) };
    }
  }
  return null;
}
/**
 * Whether a folder lies outside the project that the current folder belongs to, and is not the current folder. For what the
 * person asked to have tried: their own tools may lie in their home, which is never the system's.
 */
export function outsideProject(folder: string, look: Look = {}): boolean {
  const h = here(look);
  if (!h.path.isAbsolute(folder)) return false;
  const real = h.disk.real(folder) ?? folder, cwd = look.cwd ?? attempt(() => process.cwd()), at = cwd === null ? null : h.disk.real(cwd) ?? cwd;
  return laidBySystem(h, real) || (!inProject(h, folder) && !inProject(h, real) && (at === null || same(h, real) !== same(h, at)));
}
export interface ProjectProgram { project: true; says: string; next: string }
/** The first program on PATH, a reason to leave it alone, or null if none was found. */
export function personsOwn(name: string, look: Look = {}): string | ProjectProgram | null {
  const found = firstOnPath(name, look), h = here(look);
  if (!found) return null;
  if (outsideProject(h.path.dirname(found.file), look) && outsideProject(h.path.dirname(h.disk.real(found.file) ?? found.file), look)) return found.file;
  return { project: true, says: `The first ${name} on PATH belongs to this project. rightnow did not start it.`, next: "Run the line from another folder." };
}
/**
 * The first program of this name on PATH that is not the system's: a cluster's, an environment's or one in the person's own
 * folders. For what they run by name alone. `project`: only the project that this is called in has one, and nothing starts
 * that. `path`: PATH without the project, for what the program itself starts. A folder that is not a whole path names none.
 */
export function personsProgram(name: string, look: Look = {}): { file: string; project: boolean; path: string } | null {
  if (!/^[\w.+-]+$/.test(name)) return null;
  const h = here(look), all = [...new Set(pathOf(h).split(h.path.delimiter))].filter(f => h.path.isAbsolute(f));
  let theirs: string | null = null, projects: string | null = null;
  for (const folder of all) {
    const file = h.path.join(folder, h.windows ? `${name}.exe` : name);
    if (!h.disk.program(file) || systemFolder(h, folder) !== null) continue;
    if (outsideProject(folder, look) && outsideProject(h.path.dirname(h.disk.real(file) ?? file), look)) { theirs = file; break; }
    projects ??= file;
  }
  const file = theirs ?? projects;
  return file === null ? null : { file, project: theirs === null, path: all.filter(f => outsideProject(f, look)).join(h.path.delimiter) };
}
