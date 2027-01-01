import { accessSync, constants, lstatSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { npmPackage } from "./api/client.ts";
import { signOut } from "./auth/session.ts";
import { baseDir, preparationFolders, preparationIn, recordIn, signInPlaces, type SignInPlaces } from "./auth/store.ts";
import type { Command } from "./commands.ts";
import { bool, only, parse, type Parsed } from "./core/args.ts";
import { END_SESSION_URL } from "./core/codes.ts";
import { CliError, OPTIMIZATIONS_PAGE, usage } from "./core/errors.ts";
import { homeFolder, inHome, removeEmpty } from "./core/files.ts";
import { commandLine, fitsAnswer, lineShell, psQuote, type Io, type Result } from "./core/output.ts";
import { firstOnPath } from "./core/programs.ts";
import { sizeWords } from "./core/size.ts";
import { colourOn, marks, paintLines } from "./core/style.ts";
import { answeredYes, type Keyboard } from "./core/yes.ts";
import { faultFolder } from "./fault.ts";
import { detachedRunning } from "./kit/local.ts";
import { cacheRoot, verifyRoot } from "./kit/uk.ts";
import { kitsAround, kitsIn, kitWarning, lookOnce, macUses, real, seenInUse, takeHome, takeKit, windowsUses, type KitHere, type KitWhy, type Programs, type Uses } from "./leave-kits.ts";
import { besideProgram, rightnowFolder, shellLines, takeLines, WINDOWS_PATH, withoutEntry, type LineHere, type StoredPath, type UserPath } from "./leave-path.ts";
import { EACH_TOOL, noticesBeside, toolLine } from "./leave-tool.ts";
import { isListFile, LIST_FILE } from "./list-words.ts";
import { hfRoots } from "./machine/hf.ts";
import { modelNotes, recordsMade } from "./models/road.ts";
import { ownLeave } from "./own/road.ts";
import { withProfile, type ProfileContext } from "./profiles/context.ts";
import { personHere } from "./profiles/profiles.ts";
import { listProfiles, loadProfile, privateCollection } from "./profiles/store.ts";
import { displayablePath, REAL_SETUP, type SetupSystem } from "./setup/agent.ts";
import { setupAll } from "./setup/all.ts";

type Env = Record<string, string | undefined>;

/**
 * `rightnow uninstall`: all that rightnow put on this computer, taken away after one yes. It looks first and changes nothing,
 * shows the whole list with its sizes and what stays, and then asks once.
 *
 * - Only a person at their own terminal says yes, and Enter is a no. In a coding agent, over a pipe, with --json and with
 *   --dry-run it shows the list and the one line, and takes nothing away. No flag changes that.
 * - While an order holds this computer it says so and stops before anything goes. It never ends a run.
 * - It deletes files by their exact names and folders only once they are empty. A link is never followed. What rightnow did not
 *   put there stays, and is named.
 * - The sign-in has a folder of our own, and the usual one around it where another program keeps files too. There a file goes
 *   only when its name and what stands in it are ours, and no other name is read out. A folder that the sign-in does not use
 *   as it is stays, with the step that sets it right, and the rest goes.
 * - A kit goes only with --kits, and only one that no program uses (leave-kits.ts).
 * - The program goes only out of this person's own home folder. Anywhere else another account can use it, for a paid run too.
 * - Only in a folder of our own can the installer's PATH line go with the program (leave-path.ts).
 * - Once the program goes, no word says to type a command of it: what needs one is said before the yes, and after it the step
 *   that works without the program. The last line names what is still here.
 */
export interface LeaveDeps {
  env?: Env;
  platform?: string;
  /** Whether a person sits here (profiles.ts personHere). A test says it. */
  person?: boolean;
  /** Where the question stands and is answered. */
  keyboard?: Keyboard;
  /** This program, as setup sees the computer. */
  sys?: SetupSystem;
  /** The file that runs now. */
  program?: string;
  /** The folder where the command is typed. */
  cwd?: string;
  /** The user's part of the PATH on Windows. A test plays it. */
  userPath?: UserPath | null;
  /** Whether a program uses this folder, as a Mac is asked. A test says it. */
  uses?: Uses;
  /** What the programs that run tell, as Linux is read. A test says it. */
  programs?: () => Programs;
  own?: ReturnType<typeof ownLeave>;
  out?: (env: Env) => ReturnType<typeof signOut>;
}

type What = "offer" | "python" | "agent" | "sign_in" | "profiles" | "notes" | "settings" | "cache" | "kit" | "program" | "shell_line" | "program_files";
type StayWhat = What | "kits" | "kit_cache" | "models" | "record" | "token" | "project_skill" | "runs" | "other";
type Why = KitWhy | "only_by_its_word" | "kits_use_it" | "not_told" | "others_use_it" | "kept_by_setup" | "yours" | "goes_on" | "its_own_tool" | "after_this" | "not_used" | "ends_the_sign_in" | "not_ended_there" | "not_removed" | "with_the_program" | "not_this_one";
interface Goes { what: What; says: string; path?: string; bytes?: number; at_least?: true; how?: string }
interface Stays {
  what: StayWhat; says: string; path?: string; bytes?: number; at_least?: true; why: Why; how?: string;
  /** The step that works without this program. It is said once the program is gone, or goes last by a line of its own. */
  then?: string;
  /** It is of rightnow, so the last line names it. A word of its own where `says` is none for that line. */
  ours?: true | string;
}
interface Size { bytes: number; at_least?: true }

const KIT_STAYS: Readonly<Record<KitWhy, string>> = {
  in_use: "A program uses it now. End that program, then run this again.",
  not_seen: "rightnow could not see whether a program uses it, so it stays. End what uses it, then run this again.",
  not_ours: "Something that rightnow did not put there lies in it. Move that out, or delete the folder yourself.",
  changed: "A file of it was changed. Delete the folder yourself if you do not need it.",
  unread: "Its own list does not read, so rightnow cannot tell what is in it. Delete the folder yourself if you do not need it.",
  held: "Not every file of it could be deleted. Run this again, or delete the folder yourself.",
  a_copy: "The file that a pull writes beside a kit is not there or does not read, so this can be a copy of yours. Delete the folder yourself if you do not need it.",
  not_private: "rightnow cannot tell that only you can change this folder, so it deletes nothing in it. Delete the folder yourself if you do not need it.",
  renamed: "Windows did not give this folder its name back. Take .leaving off the end of the name to keep the kit, or delete the folder yourself.",
};
const KIT_LATER: Partial<Record<KitWhy, string>> = {
  in_use: "A program uses it. Delete the folder yourself once that program has ended.",
  not_seen: "rightnow could not see whether a program uses it. Delete the folder yourself once none does.",
};
/** A Mac and Windows have no list of their programs that rightnow reads by itself, as Linux has, so the system is asked. */
const usesOf = (d: LeaveDeps): Uses | null => { const on = d.platform ?? process.platform; return on === "darwin" ? d.uses ?? macUses : on === "win32" ? d.uses ?? windowsUses() : null; };
const ADD_KITS = "They keep working. If they shall go too, add --kits now: rightnow uninstall --kits", KEEP_KITS = "They keep working without rightnow. Delete the folder yourself once you use no kit in it.";
const ONE_KIT = "It keeps working. If it shall go too, add --kits now: rightnow uninstall --kits", KEEP_ONE = "It keeps working without rightnow. Delete this folder yourself once you do not use it.";

/** The folder where this was typed. One that is gone is none. */
const hereNow = (): string => { try { return process.cwd(); } catch { return "."; } };
const stat = (path: string) => { try { return lstatSync(path); } catch { return null; } };
const names = (dir: string): string[] => { try { return stat(dir)?.isDirectory() ? readdirSync(dir) : []; } catch { return []; } };
const LOOK_MS = 4000;
/** How much lies there. No link is followed, and after some seconds it says what it has. */
function sizeOf(paths: readonly string[], until: number): Size {
  let bytes = 0, whole = true;
  const open = [...paths];
  while (open.length) {
    if (Date.now() > until) { whole = false; break; }
    const at = open.pop()!, st = stat(at);
    if (st?.isDirectory()) { try { for (const n of readdirSync(at)) open.push(join(at, n)); } catch { whole = false; } } else if (st?.isFile()) bytes += st.size;
  }
  return { bytes, ...(!whole && { at_least: true as const }) };
}

const PROFILE = "profile.json", SIGN_IN = "credentials.json";
const TMP = "(?:\\.[0-9a-f]{24}\\.tmp)?$";
/** The small notes that rightnow keeps in its cache folder, by their whole names. Kits keep theirs beside these, and those stay. */
const NOTES: readonly (readonly [string, RegExp])[] = [
  ["rightnow-brief", new RegExp("^asked\\.json" + TMP)],
  ...[modelNotes()].flatMap(n => n ? [[n.folder, new RegExp(`^(?:${n.names.map(x => x.replaceAll(".", "\\.")).join("|")})` + TMP)] as const] : []),
  ["rightnow-copies", new RegExp("^taken\\.json" + TMP)],
  ["rightnow-place", /^asked$/],
  ["rightnow-bench", /^asked$/],
  ["rightnow-errors", new RegExp("^last(?:-\\d{13}-[a-f0-9]{16})?\\.json" + TMP)],
];
/** A file of the sign-in's folder. `shared`: other files lie there too, so what stands in it has to say that it is ours. */
const settingIn = (dir: string, shared: boolean) => (name: string): boolean => LIST_FILE.test(name) ? !shared || isListFile(join(dir, name)) : recordIn(dir, name, shared) === "ours";
const LOG_NOTE = /^log-[0-9a-f]{32}$/;
const RUN_NOTES = (name: string): boolean => LOG_NOTE.test(name) || /^run-[0-9a-f]{32}(?:\.[0-9a-z.]+\.tmp)?$|^\.new-[0-9a-f]{32}$/.test(name);
interface Folder {
  dir: string;
  ours: (name: string) => boolean;
  /** The person made this folder or a link to it, so it stays when it is empty. */
  keep?: boolean;
  /** What else lies in it is another program's or the person's: no name of it is read out. */
  quiet?: boolean;
}
const files = (f: Folder): string[] => names(f.dir).filter(n => f.ours(n) && stat(join(f.dir, n))?.isFile()).map(n => join(f.dir, n));
/** What stands in a folder of ours and is not ours. A link in the place of our folder is not followed: it is named itself. */
const foreign = (f: Folder): string[] => {
  const st = stat(f.dir);
  return !st || f.quiet ? [] : !st.isDirectory() ? [f.dir] : names(f.dir).map(n => join(f.dir, n)).filter(at => !f.ours(basename(at)) || !stat(at)?.isFile());
};
const NOT_OURS = { what: "other", says: "Not from rightnow", why: "not_ours", how: "Look at it yourself." } as const;
/** Deletes the files of ours in it, then the folder once it is empty. `stuck`: files of ours that did not go. `others`: what is not ours. */
function clear(f: Folder): { stuck: string[]; others: string[] } {
  const st = stat(f.dir);
  if (!st?.isDirectory()) return { stuck: [], others: st ? [f.dir] : [] };
  for (const path of files(f)) try { unlinkSync(path); } catch { /* it is in stuck */ }
  if (!f.keep) try { removeEmpty(f.dir); } catch { /* it still holds something */ }
  return { stuck: files(f), others: foreign(f) };
}
/** The folders of the sign-in, and those of rightnow prepare. One of these can lie in one of the others, so they go first. */
const homesOf = (at: SignInPlaces): Folder[] => at.places.map(p => ({ dir: p.dir, ours: settingIn(p.dir, p.shared), keep: p.keep, quiet: p.shared || p.keep }));
const preparedOf = (at: SignInPlaces, env: Env): Folder[] => preparationFolders(at, env)
  .map(p => ({ dir: p.dir, ours: (name: string) => preparationIn(p.dir, name, p.shared), quiet: p.shared }))
  // An empty folder of that name in a shared one can be another program's.
  .filter(f => stat(f.dir) && (!f.quiet || files(f).length > 0));
const faultFiles = new RegExp("^(?:local\\.json|daily)\\.lock$|^(?:local\\.json|always|daily|retry)" + TMP);
const faults = (dir: string): Folder => ({ dir, ours: name => faultFiles.test(name) });
const caches = (root: string): Folder[] => NOTES.map(([name, known]) => ({ dir: join(root, name), ours: n => known.test(n) }));

interface Program { how: "npm" | "direct" | "other"; path: string; beside: string[] }
/** A program of ours that an update set aside while it still ran, by the name that our installers give it and take away by. */
const SET_ASIDE = /^\.rightnow\.previous\.[0-9]{1,9}(?:\.exe)?$/;
/** How this program came here. Null: it runs from its source, or once from npm's own cache, so nothing is installed. */
export function programHere(path: string): Program | null {
  if (!/^rightnow(?:\.exe)?$/i.test(basename(path.replaceAll("\\", "/"))) || /[\\/]_npx[\\/]/.test(path)) return null;
  if (npmPackage(path) !== null) return { how: "npm", path, beside: [] };
  const beside = noticesBeside(path);
  if (!beside.length || !stat(path)?.isFile()) return { how: "other", path, beside };
  const aside = names(dirname(path)).filter(n => SET_ASIDE.test(n)).map(n => join(dirname(path), n)).filter(at => stat(at)?.isFile());
  return { how: "direct", path, beside: [...beside, ...aside] };
}

/**
 * Each other program that a terminal can start by the name rightnow once this one is gone: on the PATH, and in the two folders
 * of our own installer. Whose it is nobody here can tell. What a tool put into the PATH to start this very program is no other one.
 */
function othersNamed(path: string, platform: string, env: Env): string[] {
  const win = platform === "win32", home = homeFolder(env, platform), real = (at: string): string => { try { return realpathSync(at); } catch { return at; } }, mine = real(path);
  // npm starts it from a small file beside its packages, or over a link into them.
  const inner = npmPackage(path) === null ? -1 : path.search(/[\\/]node_modules[\\/]/), around = inner < 0 ? null : path.slice(0, inner), packages = around === null ? null : join(around, "node_modules");
  const starts = (file: string): boolean => real(file) === mine || (packages !== null && (real(file).startsWith(real(packages) + sep) || dirname(file) === join(packages, ".bin") || (win && resolve(dirname(file)) === resolve(around!))))
    // uv and pipx leave a second copy on Windows.
    || (win && toolLine(path, platform, env) !== null && stat(file)?.size === stat(path)?.size);
  const folders = [...(Object.entries(env).find(([k]) => k.toUpperCase() === "PATH")?.[1] ?? "").split(delimiter), join(home, ".local", "bin"), join(home, ".local", "share", "rightnow-cli", "bin")].filter(isAbsolute);
  const found = new Map<string, string>();
  for (const folder of folders) {
    const file = firstOnPath("rightnow", { env: { PATH: folder }, platform })?.file;
    if (file && !starts(file) && !found.has(real(file))) found.set(real(file), file);
  }
  return [...found.values()];
}

interface Seen {
  own: ReturnType<typeof ownLeave>;
  here: ReturnType<NonNullable<ReturnType<typeof ownLeave>>["ownHere"]> | null;
  busy: { why: "run" | "offer" | "unread" | "works_here" | "kit_check"; says: string; next: string } | null;
  goes: Goes[];
  stays: Stays[];
  kits: KitHere[];
  profiles: ProfileContext[];
  resumes: Folder | null;
  /** What the installer wrote for the PATH and goes with the program: the files of the person's shells, or the entry on Windows. */
  path: { dir: string; files: string[]; windows: { store: UserPath; was: StoredPath; now: string } | null } | null;
  /** The sign-in's places as the list said them. */
  at: SignInPlaces;
  collection: string | null;
  signedIn: boolean;
  /** A file with the name of our sign-in lies in a folder that the person named, and what stands in it is not ours. */
  unsure: boolean;
  setup: boolean;
  program: Program | null;
}

function busyOf(own: Seen["own"], here: Seen["here"], env: Env, person: boolean): Seen["busy"] {
  const held = own && here ? own.holdsHere(here, person) : null;
  if (held) return held;
  const check = ((): boolean => { try { return detachedRunning(env).length > 0; } catch { return false; } })();
  return check ? { why: "kit_check", says: "The check of a kit runs here now.", next: "Wait until it has ended. Then run this again." } : null;
}

/** What holds this computer now, asked again once the offer is ended. An offer that stands here then is a new one, so it holds too, also where no window keeps it open. */
function begunSince(s: Seen, env: Env): Seen["busy"] {
  const here = s.own?.ownHere(env) ?? null, lent = here?.lent;
  return busyOf(s.own, here && lent?.what === "offer" && !lent.works && !lent.away ? { ...here, itself: true, lent: { ...lent, works: true } } : here, env, true);
}
/** Something holds this computer, so nothing goes from here on. `gone`, `left` and `stays`: how it stands by then. */
function heldNow(b: NonNullable<Seen["busy"]>, s: Pick<Seen, "goes" | "stays">, gone: readonly Goes[] = [], left: readonly Stays[] = [], stays: readonly Stays[] = s.stays): Result {
  const m = marks(), more = stays.filter(x => !s.stays.includes(x)), nothing = gone.length || left.length ? "Nothing else was taken away." : "Nothing was taken away.";
  return { command: "uninstall", data: { state: "busy", reason: b.why, ...told({ goes: s.goes.filter(g => !gone.includes(g)), stays }), ...(gone.length > 0 && { gone: gone.map(went) }), ...(left.length > 0 && { left: left.map(bare) }), says: b.says, next_step: b.next },
    text: [...gone.map(wentLine), ...(left.length ? ["", "This did not go", ...left.flatMap(item)] : []), ...(more.length ? ["", "This stays", ...more.flatMap(item)] : []), ...(gone.length || left.length || more.length ? [""] : []), `${m.failed} ${b.says}`, nothing, `${m.wait} ${b.next}`].join("\n"),
    exit: "refused", exitMeans: `${nothing} Something holds this computer now, and data.reason says what.` };
}

const askFor = (when: string, line: string): string => line.includes("\n") ? `${when}, by the tool that installed it:\n${line}` : `${when}: ${line}`;
/** The line that takes the program away. After a tool of Python it is that tool's own, and where nothing says which one it was, each of them. */
const removeProgram = (p: Program, platform: string, env: Env): string => {
  if (p.how === "npm") return `npm uninstall -g ${npmPackage(p.path)}`;
  if (p.how === "other") return toolLine(p.path, platform, env)?.line ?? EACH_TOOL.join("\n");
  const all = [p.path, ...p.beside];
  return platform === "win32" ? `Remove-Item -LiteralPath ${all.map(psQuote).join(",")}` : commandLine(["rm", "--", ...all], lineShell(platform, env));
};

/** A folder that the sign-in does not use as it is. It stays, and nothing in it is touched. */
const refusedItem = (at: SignInPlaces): Stays => ({ what: "settings", says: "The sign-in's folder. rightnow does not use it as it is now", ...(at.at !== null && { path: at.at }), why: "not_used", ours: "the sign-in's folder",
  how: at.at === null ? `RIGHTNOW_CONFIG_DIR names no folder that can be used. ${at.holds ? "Correct it, or take it out of this shell. Then run this again." : "Take it out of your shell's file."}`
    : !at.holds ? "No sign-in lies in it. Look at it yourself, and delete what is from rightnow." : at.refused?.hint ?? "Look at it yourself. Then run this again." });

/** Whether this user may take a file out of its folder. */
const mayDelete = (path: string): boolean => { try { accessSync(dirname(path), constants.W_OK); return true; } catch { return false; } };

const LINE = "The line that puts rightnow's folder in your PATH", ENTRY = "rightnow's folder in your own PATH";
const lineWords = (l: LineHere): string => `Line ${l.line}${displayablePath(l.text) ? `: ${l.text}` : ""}`;
const inPath = (dir: string, env: Env): boolean => (Object.entries(env).find(([k]) => k.toUpperCase() === "PATH")?.[1] ?? "").split(delimiter).some(at => at !== "" && resolve(at) === resolve(dir));
const ENTRY_BY_HAND = (step = "Take it out yourself"): string => `${step}: open Start, type environment variables, choose to edit those of your account, then Path.`;
/** What makes the name rightnow work in this person's terminals. `leaves`: the program goes now, or by the line that the person types last. */
function pathHere(program: Program, leaves: boolean, platform: string, env: Env, d: LeaveDeps): Pick<Seen, "goes" | "stays" | "path"> {
  const goes: Goes[] = [], stays: Stays[] = [], direct = program.how === "direct", dir = dirname(program.path), win = platform === "win32";
  // An exact match in a shared folder can be the person's own line, even if rightnow is the last program there.
  const alone = direct && besideProgram(program.path, program.beside)?.length === 0, may = alone && leaves;
  const remove = may && rightnowFolder(dir, env);
  const kept = (how: string): Pick<Stays, "why" | "how" | "ours"> => {
    if (!leaves) return { ours: true, why: "with_the_program", how: `${how}Take it out once the program is gone.` };
    if (!alone) return { ours: true, why: "others_use_it", how: `${how}Other programs in that folder need it.` };
    const step = "Take it out yourself only if other programs do not need this folder";
    return { why: "yours", how: how + (win ? ENTRY_BY_HAND(step) : `${step}.`) };
  };
  const lines = shellLines(direct && !win ? dir : null, env), files: string[] = [];
  for (const path of new Set(lines.filter(l => l.is === "exact").map(l => l.path))) {
    const said = lines.filter(l => l.is === "exact" && l.path === path).map(lineWords).join("\n");
    if (remove) { files.push(path); goes.push({ what: "shell_line", says: LINE, path, how: said }); } else stays.push({ what: "shell_line", says: LINE, path, ...kept(`${said}\n`) });
  }
  for (const l of lines.filter(l => l.is === "held")) stays.push({ what: "shell_line", says: LINE, path: l.path, ...(may ? { ours: `a line in ${shown(l.path)}`, why: "yours", how: `${lineWords(l)}\nrightnow does not change this file as it stands. Take the line out yourself.` } : kept(`${lineWords(l)}\n`)) });
  if (may) for (const l of lines.filter(l => l.is === "near" && /rightnow/i.test(l.text))) stays.push({ what: "shell_line", says: "A line that names rightnow's folder for your PATH", path: l.path, why: "yours", how: `Line ${l.line}. It is not as the installer of rightnow writes it, so it stays. Take it out yourself if you do not need it.` });
  if (leaves) for (const l of lines.filter(l => l.is === "tab")) stays.push({ what: "shell_line", says: "A line of yours that asks rightnow for the words of Tab", path: l.path, why: "yours", how: `Line ${l.line}. Take it out yourself, or each new terminal says that rightnow is not there.` });
  const tab = join(homeFolder(env), "rightnow-completion.ps1");
  if (leaves && stat(tab)?.isFile()) stays.push({ what: "shell_line", says: "The words of Tab for PowerShell, which you saved", path: tab, why: "yours", how: "Delete this file yourself, and the line with its name in your PowerShell profile." });
  if (may && !win && inPath(dir, env) && !lines.some(l => l.is !== "tab")) stays.push({ what: "shell_line", says: "This folder is in your PATH, and the files of your shells hold no line for it", path: dir, why: "yours",
    how: basename(env.SHELL ?? "") === "fish" && displayablePath(dir) ? `fish keeps it by itself. To take it out: set -U fish_user_paths (string match -v -- '${dir.replace(/[\\']/g, "\\$&")}' $fish_user_paths)` : "Take it out yourself where you put it there, if you do not need it." });
  if (!direct || !win) return { goes, stays, path: files.length ? { dir, files, windows: null } : null };

  const store = d.userPath !== undefined ? d.userPath : process.platform === "win32" ? WINDOWS_PATH : null, was = store?.read() ?? null, entry = was && withoutEntry(was.value, dir, env);
  if (store && was && entry && entry.now !== null) {
    if (remove) goes.push({ what: "shell_line", says: ENTRY, path: dir, how: "Every other entry there stays as it is." });
    else stays.push({ what: "shell_line", says: ENTRY, path: dir, ...kept("") });
    return { goes, stays, path: remove ? { dir, files, windows: { store, was, now: entry.now } } : null };
  }
  if (may && (entry?.near ? /[\\/]rightnow([\\/]bin)?$/i.test(dir) : !was && inPath(dir, env))) stays.push({ what: "shell_line", says: ENTRY, path: dir, why: "yours", ...(!entry?.near && { ours: true as const }), how: `${entry ? "It is not as the installer of rightnow writes it, so it stays." : "rightnow could not read it."} ${ENTRY_BY_HAND()}` });
  return { goes, stays, path: null };
}

/** Looks at everything, and changes nothing. */
async function look(io: Io, env: Env, sys: SetupSystem, d: LeaveDeps, withKits: boolean, person: boolean): Promise<Seen> {
  const until = Date.now() + LOOK_MS, own = d.own === undefined ? ownLeave() : d.own, here = own?.ownHere(env) ?? null, busy = busyOf(own, here, env, person);
  const goes: Goes[] = [], stays: Stays[] = [], platform = d.platform ?? process.platform;
  if (own && here?.lent && !busy) goes.push({ what: "offer", says: own.SAYS.offer });

  // Kits: our own folder in the home folder, and the one of each saved profile.
  // One that cannot be read is not the same as none: a sign-in in it stays valid.
  let lost = false;
  const collection = ((): string | null => { try { const at = privateCollection(env, false, "profiles") ?? null; if (at !== null && stat(at)) readdirSync(at); return at; } catch { lost = true; return null; } })();
  const keys = collection === null ? [] : names(collection).filter(n => /^[0-9a-f]{64}$/.test(n) && stat(join(collection, n))?.isDirectory());
  const places = [join(homeFolder(env), "rightnow"), ...keys.map(k => join(collection!, k, "kits"))];
  const now = lookOnce(d.programs), found = places.map(at => kitsIn(at, env, now)), around = kitsAround(env, d.cwd ?? hereNow(), found.flatMap(f => f.kits), now);
  const all = [...found.flatMap(f => f.kits), ...around.kits];
  if (withKits) await seenInUse(all, usesOf(d));
  const taken = withKits ? all.filter(k => k.why === null) : [], kept = all.filter(k => !taken.includes(k));
  // A sign-in can lie in a folder that is not used, and a kit that rightnow started needs it at its next start. Else the program goes, or the person types its line last.
  const at = signInPlaces(env), program = programHere(d.program ?? process.execPath);
  const started = kept.some(k => k.started) || names(join(dirname(verifyRoot(env)), "serve")).some(id => !taken.some(k => k.id === id));
  const fate = !program ? null : at.refused && at.holds ? "ends_the_sign_in" : started ? "kits_use_it" : program.how !== "direct" ? "its_own_tool" : platform === "win32" ? "after_this" : inHome(program.path, env) ? "goes" : "others_use_it";
  const leaves = fate === "goes" || fate === "after_this" || fate === "its_own_tool";
  for (const k of taken) goes.push({ what: "kit", says: `Kit ${k.id}`, path: k.dir, bytes: k.bytes, ...(k === taken[0] && { how: kitWarning(platform) }) });
  const kitLeft = (k: KitHere): string => `kit ${k.id}${k.open ? ` in ${shown(k.dir)}` : ""}`;
  // --kits would not take these either, so that is not what the person is told.
  for (const k of withKits ? kept : kept.filter(k => k.open && k.why !== null)) stays.push({ what: "kit", says: `Kit ${k.id}`, path: k.dir, bytes: k.bytes, why: k.why!, how: KIT_STAYS[k.why!], ...(KIT_LATER[k.why!] && { then: KIT_LATER[k.why!] }), ours: kitLeft(k) });
  if (!withKits) {
    places.forEach((place, i) => {
      const here = found[i]!.kits, homes = [...new Set(here.map(k => k.home))];
      if (here.length) stays.push({ what: "kits", says: here.length === 1 ? "1 kit" : `${here.length} kits`, path: homes.length === 1 ? homes[0]! : place, bytes: here.reduce((n, k) => n + k.bytes, 0), why: "only_by_its_word", how: ADD_KITS, then: KEEP_KITS, ours: true });
    });
    // Beside the person's own files each kit is named by its own folder.
    for (const k of around.kits.filter(k => k.why === null)) stays.push({ what: "kits", says: `Kit ${k.id}`, path: k.dir, bytes: k.bytes, why: "only_by_its_word", how: ONE_KIT, then: KEEP_ONE, ours: kitLeft(k) });
  }
  // A place that is only known from a note is enough to name the folder, never to take it away.
  const named = new Set(all.flatMap(k => k.open ? [k.dir] : [k.dir, k.home]).map(real));
  for (const path of new Set([...around.noted, ...(here?.kits ?? [])].map(real))) {
    if (!named.has(path)) stays.push({ what: "kit", says: "A kit folder that rightnow knows of", path, why: "yours", how: "Check this folder yourself before removing any kit files.", ours: `a kit in ${shown(path)}` });
  }
  for (const at of new Set([...found.flatMap(f => f.links), ...around.links])) stays.push({ what: "kits", says: "A link where rightnow keeps kits", path: at, why: "not_ours", ours: true, how: "rightnow does not follow it, so the kits behind it stay. Look there yourself." });
  for (const at of found.flatMap(f => f.strange)) stays.push({ what: "other", says: "A folder of a run that does not read", path: at, why: "unread", how: KIT_STAYS.unread, ours: true });
  for (const [at, says] of [[verifyRoot(env), "What the checks of kits left"], [join(dirname(verifyRoot(env)), "serve"), "What the engine of a kit keeps for a quick start"]] as const)
    if (names(at).length) stays.push({ what: "kit_cache", says, path: at, ...sizeOf([at], until), why: "yours", how: "Delete this folder yourself once you use no kit.", ours: true });

  // Our Python with its engine files. A kit that stays and runs in it keeps it.
  if (own && here?.pythons.length) {
    const needs = here.kits?.filter(at => !taken.some(k => k.dir === at || (!k.open && k.home === at))) ?? null;
    for (const { at: path, folders } of here.places) {
      const size = sizeOf(folders, until);
      if (needs?.length === 0) goes.push({ what: "python", says: own.SAYS.python, path, ...size });
      else stays.push({ what: "python", says: own.SAYS.python, path, ...size, why: needs ? "kits_use_it" : "not_told", ours: true,
        how: `${needs ? own.SAYS.kept : own.SAYS.unknown} ${leaves ? own.SAYS.myself : own.SAYS.later}` });
    }
  }

  // One that another container or computer with this home folder made is taken away there alone.
  for (const e of own && here ? own.madeElsewhere(env) : []) stays.push({ what: "python", ...e, why: "yours", ours: true });

  const agents = (await setupAll(parse(["setup", "--remove", "--dry-run"], new Set(["dry-run", "remove"])), io, { sys, person: false })).data as { agents?: { agent: string; path: string; state: string }[] };
  const planned = agents.agents?.filter(a => a.state === "planned") ?? [];
  for (const a of planned) goes.push({ what: "agent", says: `What rightnow setup wrote for ${a.agent}`, path: a.path });
  for (const a of agents.agents?.filter(x => x.state === "kept") ?? []) stays.push({ what: "agent", says: `A file of ${a.agent}`, path: a.path, why: "kept_by_setup", how: "Look there yourself for an entry named rightnow.", ours: `what stands of it in a file of ${a.agent}` });

  // By the files alone: a look asks no keychain, and moves no record of an earlier version to its new place.
  const homes = homesOf(at), shared = at.places.filter(p => p.shared);
  const signedIn = at.places.some(p => recordIn(p.dir, SIGN_IN, p.shared) === "ours");
  // In a folder that the person named, credentials.json can be the file of another program, and a sign-out would take it.
  const unread = shared.flatMap(p => names(p.dir).filter(n => { const whose = recordIn(p.dir, n, true); return whose === "unread" || (at.named && n === SIGN_IN && whose === "other"); }).map(n => join(p.dir, n)));
  const unsure = at.named && unread.some(path => basename(path) === SIGN_IN);
  if (signedIn) goes.push({ what: "sign_in", says: "Your sign-in on this computer. RightNow is asked to end it there too" });
  const profiles: ProfileContext[] = [];
  for (const name of ((): string[] => { try { return listProfiles(env, true).map(p => p.name); } catch { return []; } })()) try { profiles.push(loadProfile(name, env).context); } catch { /* it stays, and is named below */ }
  const saved = keys.filter(k => stat(join(collection!, k, PROFILE)) !== null).length;
  if (lost && !at.refused) stays.push({ what: "profiles", says: "The folder of saved profiles could not be read", path: dirname(baseDir(env)), why: "unread", how: `It lies in this folder. If you saved a profile, its sign-in still works: end it in the console, under Signed-in terminals: ${END_SESSION_URL}`, ours: "saved profiles" });
  if (saved) goes.push({ what: "profiles", says: saved === 1 ? "1 saved profile with its sign-in" : `${saved} saved profiles with their sign-ins`, path: collection! });

  const resumes = ((): Folder | null => { try { const dir = privateCollection(env, false, "resumes"); return dir ? { dir, ours: RUN_NOTES } : null; } catch { return null; } })();
  const prepared = preparedOf(at, env);
  // Our own folder goes too where a sign-out left it empty.
  const empty = (f: Folder): boolean => !f.quiet && stat(f.dir)?.isDirectory() === true && names(f.dir).length === 0 && mayDelete(f.dir);
  for (const f of [...homes, ...(resumes ? [resumes] : [])]) {
    const ours = files(f);
    const logs = f === resumes && ours.some(path => LOG_NOTE.test(basename(path)));
    if (ours.length || empty(f)) goes.push({ what: "settings", says: logs ? "Settings and saved log positions" : "Settings", path: f.dir });
  }
  for (const f of prepared) if (files(f).length) goes.push({ what: "cache", says: "What rightnow prepare keeps of a preparation", path: f.dir });
  for (const f of caches(cacheRoot(env))) if (files(f).length) goes.push({ what: "cache", says: "A small note that rightnow keeps for itself", path: f.dir });
  const reports = [faults(faultFolder(env))];
  for (const key of keys) {
    const cache = join(collection!, key, "cache");
    if (stat(cache)?.isDirectory()) reports.push(faults(join(cache, "rightnow-faults")));
  }
  for (const f of reports) if (files(f).length) goes.push({ what: "cache", says: "Local fault reports from rightnow", path: f.dir });
  const notes = own && here ? own.notesHere(env) : null;
  if (own && here && notes?.ours) goes.push({ what: "notes", says: own.SAYS.notes, path: here.root });
  if (notes?.cases) goes.push({ what: "program_files", ...notes.cases });

  // One of our folders in another one of ours is no stranger there.
  const inner = [...homes, ...prepared].filter(f => stat(f.dir)?.isDirectory()).map(f => f.dir);
  for (const path of [...[...prepared, ...homes, ...(resumes ? [resumes] : []), ...caches(cacheRoot(env)), ...reports].flatMap(foreign), ...(notes?.foreign ?? [])]) if (!inner.includes(path)) stays.push({ ...NOT_OURS, path });
  if (at.refused) stays.push(refusedItem(at));
  for (const path of unread) stays.push({ what: "sign_in", says: "A file that does not read as the sign-in of rightnow", path, why: "unread", ...(!at.named && { ours: true as const }),
    ...(at.named && basename(path) === SIGN_IN ? { how: "If it is from rightnow, before you say yes: rightnow logout", then: `If it is from rightnow, delete it yourself. End that sign-in in the console: ${END_SESSION_URL}` } : { how: "Look at it yourself. If it is from rightnow, delete it." }) });
  if (at.named) {
    const config = at.places[0]?.dir;
    if (config !== undefined && stat(config)) stays.push({ what: "settings", says: "The folder that RIGHTNOW_CONFIG_DIR names", path: config, why: "yours", how: stat(config)?.isDirectory() ? "Only the files of rightnow go out of it." : "It is no folder, so nothing goes out of it." });
    // The usual folder can hold a sign-in of its own, and without the program nobody ends it.
    const usual = signInPlaces({ ...env, RIGHTNOW_CONFIG_DIR: undefined }), other = homesOf(usual).find(f => (config === undefined || resolve(f.dir) !== resolve(config)) && files(f).length)?.dir ?? (usual.refused && usual.holds ? usual.at : null);
    if (other !== null) stays.push({ what: "sign_in", says: "Another folder with the settings of rightnow", path: other, why: "yours", ours: true,
      how: "Before you say yes, in a shell without RIGHTNOW_CONFIG_DIR: rightnow logout", then: `Delete it yourself. If a sign-in lay in it, end that in the console: ${END_SESSION_URL}` });
  } else {
    if (at.link && !at.refused) stays.push({ what: "settings", says: "A link in the place of rightnow's settings", path: at.at!, why: "yours", how: stat(at.places.find(p => p.keep)!.dir)?.isDirectory() ? "Only the files of rightnow go out of the folder behind it." : "It leads nowhere. Delete it yourself." });
    // Said only where something of ours goes out of it. Then the person knows why this folder is still there.
    for (const f of homes) if (f.quiet && (files(f).length || inner.some(dir => dirname(dir) === f.dir)) && names(f.dir).some(n => !f.ours(n) && !inner.includes(join(f.dir, n))))
      stays.push({ what: "settings", says: "A folder where something else keeps files too", path: f.dir, why: "not_ours", how: "Only the files of rightnow go out of it." });
  }

  let path: Seen["path"] = null;
  if (program) {
    const says = "The program rightnow", item = { what: "program" as const, says, path: program.path }, line = removeProgram(program, platform, env), ours = "the program rightnow";
    const by = program.how === "npm" ? "npm" : program.how === "other" ? toolLine(program.path, platform, env)?.tool : undefined;
    if (fate === "goes") goes.push({ ...item, ...sizeOf([program.path, ...program.beside], until) });
    else stays.push({ ...item, why: fate!, ours, how: fate === "ends_the_sign_in" ? "A sign-in can still lie in the folder that is not used, and this program ends it. Set that folder right, then run this again."
      // rightnow kit serve starts a kit, often from a service that the person wrote. Then the next start needs this program.
      : fate === "kits_use_it" ? `A kit was started with it, and its next start needs it. ${askFor("Once you use no kit", line)}`
        : fate === "others_use_it" ? `Other accounts on this computer can use it too. If none does: ${mayDelete(program.path) ? "" : "sudo "}${line}`
          : fate === "after_this" ? `It cannot delete itself on Windows. Type this last, in PowerShell: ${line}`
            : `It cannot delete itself${by ? ` after ${by}` : ""}. ${askFor("Type this last", line)}` });
    const more = pathHere(program, leaves, platform, env, d);
    goes.push(...more.goes);
    stays.push(...more.stays);
    path = more.path;
  }

  if (program || all.length) stays.push({ what: "kits", says: "Kits that you pulled into any other folder", why: "yours", how: "rightnow does not know where all of them lie. Their folders start with kit-. Delete them yourself." });
  const models = hfRoots(env).map(r => r.path).filter(at => names(at).some(n => n.startsWith("models--")));
  for (const at of new Set(models)) stays.push({ what: "models", says: "Model files of Hugging Face", path: at, why: "others_use_it", how: "Other programs read them too. Delete the folder yourself if none does." });
  for (const { path, how } of recordsMade(env)) stays.push({ what: "record", says: "What you recorded of your model's calls", path, why: "yours", how });
  if (env.RIGHTNOW_TOKEN) stays.push({ what: "token", says: "RIGHTNOW_TOKEN is set in this shell", why: "yours", how: `Take its line out of your shell's file. End the token itself in the console: ${END_SESSION_URL}` });
  if (planned.length) stays.push({ what: "project_skill", says: "The skill in a project, where you put one", why: "yours", how: "In that project, before you say yes: rightnow setup --target claude --remove --project", then: "Delete the folder .claude/skills/rightnow in that project yourself." });
  const older = program?.how === "direct" ? names(dirname(program.path)).filter(n => /^rightnow\.older(?:\.[0-9]+)?$/.test(n)) : [];
  for (const n of older) stays.push({ what: "other", says: "The older program of that name, which the installer set aside", path: join(dirname(program!.path), n), why: "yours", how: "Delete it yourself if you do not use it." });
  for (const path of othersNamed(d.program ?? process.execPath, platform, env)) stays.push({ what: "other", says: "Another program named rightnow", path, why: "not_this_one", how: "It is not the one that runs now, so it stays. Look at it yourself, and take it away if you do not need it." });
  if (signedIn) stays.push({ what: "runs", says: "Runs on RightNow's GPUs go on, and your balance stays yours", why: "goes_on", how: `See them here: ${OPTIMIZATIONS_PAGE}` });
  return { own, here, busy, goes, stays, kits: taken, profiles, resumes, at, collection, signedIn, unsure, setup: planned.length > 0, program, path };
}

const shown = (path: string): string => displayablePath(path) ? path : "a path with characters that are not shown";
const amount = (x: { bytes?: number; at_least?: true }): string => x.bytes ? `, ${x.at_least ? "at least " : ""}${sizeWords(x.bytes)}` : "";
const item = (x: Goes | Stays): string[] => [`  ${x.says}${amount(x)}`, ...(x.path ? [`    ${shown(x.path)}`] : []), ...(x.how ? x.how.split("\n").map(l => `    ${l}`) : [])];
const listed = (s: Pick<Seen, "goes" | "stays">): string[] => [
  ...(s.goes.length ? ["This goes", ...s.goes.flatMap(item)] : [`${marks().going} rightnow has nothing here that it can take away.`]),
  ...(s.stays.length ? ["", "This stays", ...s.stays.flatMap(item)] : []),
];
const bare = ({ says: _, then: __, ours: ___, ...x }: Stays): Omit<Stays, "says" | "then" | "ours"> => x;
const went = ({ says: _, how: __, ...x }: Goes): Omit<Goes, "says" | "how"> => x;
const wentLine = (g: Goes): string => `${marks().done} Gone: ${g.says}${amount(g)}`;
/** What the answer carries: closed words, sizes and the paths of this person's own computer. */
const told = (s: { goes: readonly Goes[]; stays: readonly Stays[] }): Record<string, unknown> => ({
  goes: s.goes.map(({ says: _, ...x }) => x), stays: s.stays.map(bare),
});

/** Keep whole entries in a long JSON preview. A person always sees the full list before the question. */
function preview(r: Result, json: boolean): Result {
  if (!json || fitsAnswer(r, 2)) return r;
  const full = r.data as { goes: unknown[]; stays: unknown[]; line?: string };
  const more = { goes: full.goes.length, stays: full.stays.length, how: "For the full list, run the same command with --dry-run --human and without --json." };
  const data = { ...full, goes: [] as unknown[], stays: [] as unknown[], more }, part = { ...r, data };
  if (!fitsAnswer(part, 2)) delete data.line;
  for (const key of ["goes", "stays"] as const) {
    for (const entry of full[key]) {
      data[key].push(entry);
      more[key]--;
      if (!fitsAnswer(part, 2)) { data[key].pop(); more[key]++; break; }
    }
  }
  return part;
}

export async function uninstall(p: Parsed, io: Io, d: LeaveDeps = {}): Promise<Result> {
  only(p, ["kits", "dry-run"]);
  if (io.entry !== "shell") throw usage("rightnow uninstall runs only in the person's own shell.", "Ask the person to run rightnow uninstall in their terminal.");
  const env = d.env ?? process.env, platform = d.platform ?? process.platform, sys = d.sys ?? REAL_SETUP, m = marks(), kits = bool(p, "kits"), dry = bool(p, "dry-run");
  const person = !dry && !io.json && (d.person ?? personHere(io, env));
  const seen = await look(io, env, sys, d, kits, person), command = "uninstall";
  const line = commandLine([sys.bin, "uninstall", ...(kits ? ["--kits"] : [])], lineShell(platform, env));
  if (seen.busy) return preview(heldNow(seen.busy, seen), io.json);
  if (!seen.goes.length) return preview({ command, data: { state: "nothing", ...told(seen) }, text: listed(seen).join("\n") }, io.json);
  if (!person) {
    const where = platform === "win32" ? "Windows Terminal" : "a terminal of their own";
    return preview({ command, data: { state: "listed", ...told(seen), line }, text: [...listed(seen), "", `${m.going} Nothing was taken away.`, `${m.wait} ${dry ? "To do it" : "Only the person does it"}: in ${where}, outside an editor and an agent, type`, `  ${line}`].join("\n"),
      ...(!dry && { exit: "refused" as const, exitMeans: "Nothing was taken away. Only the person does it, in a terminal of their own." }) }, io.json);
  }
  io.err(paintLines([...listed(seen), ""].join("\n"), colourOn(io.tty?.err === true)));
  const yes = await answeredYes("Take all of this away? [y/N] ", io.signal, false, d.keyboard);
  if (yes !== true) return { command, data: { state: "listed", ...told(seen), line }, text: `${m.going} Nothing was taken away.`, ...(yes === null && { exit: "stopped" as const }) };
  // The question can stand for hours. What came in between holds this computer just the same.
  const now = busyOf(seen.own, seen.own?.ownHere(env) ?? null, env, true);
  if (now) return heldNow(now, seen);
  return await take(seen, io, env, sys, d);
}

async function take(s: Seen, io: Io, env: Env, sys: SetupSystem, d: LeaveDeps): Promise<Result> {
  const command = "uninstall", m = marks(), quiet: Io = { ...io, err: () => {} }, platform = d.platform ?? process.platform;
  const gone: Goes[] = [], left: Stays[] = [], stays = [...s.stays];
  const of = (what: What): Goes[] => s.goes.filter(g => g.what === what), done = (what: What): void => { gone.push(...of(what)); };
  const leave = (what: StayWhat, says: string, why: Why, how: string, path?: string): void => { left.push({ what, says, ...(path && { path }), why, how, ours: true }); };

  // An offer first: RightNow says whether Start was pressed on it. If it was, or nobody knows, all of this stays as it is.
  if (s.own && s.here && (s.here.lent || s.here.clears)) {
    const r = await s.own.endOffer(quiet, env), state = (r.data as { state?: string }).state;
    if (state !== "stopped" && state !== "none") return { command, data: { state: "busy", reason: state === "left" ? "unread" : "run", ...told(s), says: "A run can hold this computer, so nothing was taken away.", next_step: s.own.SAYS.look },
      text: `${r.text}\n${m.failed} Nothing else was taken away.\n${m.wait} Next: ${s.own.SAYS.look}`, exit: "refused", exitMeans: `Nothing was taken away. A run can hold this computer, and ${s.own.SAYS.look} says more.` };
    done("offer");
  }
  for (const k of s.kits) {
    const stood = await takeKit(k, env, usesOf(d), lookOnce(d.programs)), was = of("kit").find(g => g.path === k.dir)!;
    if (stood === null) { gone.push(was); takeHome(k, env); } else leave("kit", was.says, stood.why, KIT_STAYS[stood.why], stood.path);
  }
  const pythons = of("python");
  if (pythons.length && s.own) try {
    const r = await s.own.takePython(quiet, env), data = r.data as { state?: string; still_here?: string[] }, held = data.still_here ?? [];
    for (const python of pythons) {
      if (data.state === "left" && (!held.length || held.some(at => at === python.path || dirname(at) === python.path))) leave("python", python.says, "not_removed", s.own.notTaken(python.path!, env), python.path);
      else gone.push(python);
    }
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    const { reason } = e.data ?? {}, { later, myself } = s.own.SAYS;
    stays.push(...pythons.map(python => ({ ...python, why: String(reason).startsWith("kits_") ? "kits_use_it" as const : "not_told" as const, how: later, then: myself, ours: true as const })));
  }
  if (s.setup) try {
    const r = await setupAll(parse(["setup", "--remove"], new Set(["dry-run", "remove"])), quiet, { sys, person: true });
    for (const a of (r.data as { agents?: { agent: string; path: string; state: string }[] }).agents ?? []) {
      const was = of("agent").find(g => g.path === a.path);
      if (a.state === "removed" && was) gone.push(was);
      else if (was) leave("agent", was.says, "not_removed", "It was not changed. Look there yourself for an entry named rightnow.", a.path);
    }
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    for (const a of of("agent")) if (!gone.includes(a)) leave("agent", a.says, "not_removed", "Run rightnow setup --remove.", a.path);
  }

  // To go through the kits takes minutes, and a run or an offer can begin in them. It needs the sign-in and the notes.
  let began = begunSince(s, env);
  if (began) return heldNow(began, s, gone, left, stays);

  // Each sign-in, here and at RightNow. One that RightNow did not hear of is gone here, and the console ends it there.
  const signs = d.out ?? ((e: Env) => signOut(e));
  let ended = true;
  const out = async (profile?: ProfileContext): Promise<boolean> => {
    try { const r = await withProfile(profile, async () => await signs(env)); if (r === false || r === "unreadable") ended = false; return true; }
    catch (e) { if (!(e instanceof CliError)) throw e; leave("sign_in", profile ? "The sign-in of a saved profile" : "Your sign-in on this computer", "not_removed", e.hint ?? "Run rightnow logout.", profile ? undefined : at.places[0]?.dir); return false; }
  };
  // Looked at again: the question can stand for hours, and a sign-out goes by what stands there now. A folder that the list
  // said stays whole does so, also where somebody set it right in the meantime.
  const at = s.at.refused ? s.at : signInPlaces(env), homes = homesOf(at), prepared = preparedOf(at, env);
  const signedOut = new Set<string>();
  for (const profile of s.profiles) if (await out(profile)) signedOut.add(dirname(profile.configDir));
  // Without its folder no sign-out can run. Where a sign-in can lie there, that is not done.
  const mine = s.unsure || (at.refused ? !at.holds : await out());
  if (mine) done("sign_in");
  if (at.refused && at.holds) {
    for (const x of stays.filter(x => x.why === "not_used")) stays.splice(stays.indexOf(x), 1);
    left.push(refusedItem(at));
  }
  if (!ended) stays.push({ what: "sign_in", says: "RightNow did not hear that a sign-in ended", why: "not_ended_there", how: `End it in the console, under Signed-in terminals: ${END_SESSION_URL}` });

  // RightNow was asked for each sign-in, and that waits too.
  began = begunSince(s, env);
  if (began) {
    if (signedOut.size) gone.push({ what: "sign_in", says: signedOut.size === 1 ? "The sign-in of a saved profile" : `The sign-ins of ${signedOut.size} saved profiles` });
    return heldNow(began, s, gone, left, stays);
  }

  // Then our own files, by their names. What else lies in a folder of ours is not ours: it stays, and its folder with it.
  const others: string[] = [], stuck: string[] = [];
  const wipe = (f: Folder): void => { const r = clear(f); others.push(...r.others); stuck.push(...r.stuck); };
  if (s.collection) {
    for (const key of names(s.collection)) {
      const at = join(s.collection, key), kept = join(at, "kits");
      // What a hard stop left of saving a profile.
      if (/^\.new-[0-9A-Za-z]{6}$/.test(key)) { wipe({ dir: at, ours: n => n === PROFILE }); continue; }
      if (!/^[0-9a-f]{64}$/.test(key) || !stat(at)?.isDirectory()) { others.push(at); continue; }
      if (stat(join(at, PROFILE)) && !signedOut.has(at)) { leave("profiles", "A saved profile whose sign-in did not end", "not_removed", `End that sign-in in the console: ${END_SESSION_URL} Then delete this folder yourself.`, at); continue; }
      wipe({ dir: join(at, "auth"), ours: settingIn(join(at, "auth"), false) });
      wipe({ dir: join(at, "prepare"), ours: n => preparationIn(join(at, "prepare"), n, false) });
      for (const f of caches(join(at, "cache"))) wipe(f);
      if (stat(join(at, "cache"))?.isDirectory()) wipe(faults(join(at, "cache", "rightnow-faults")));
      for (const inner of [join(at, "cache"), kept]) try { removeEmpty(inner); } catch { /* it holds a kit, or what a kit keeps */ }
      // The runs of a profile are noted beside its sign-in.
      const r = clear({ dir: at, ours: n => n === PROFILE || RUN_NOTES(n) });
      stuck.push(...r.stuck);
      others.push(...r.others.filter(path => path !== kept && !["auth", "cache", "prepare"].includes(basename(path))));
    }
    try { removeEmpty(s.collection); } catch { /* one that stays is in it */ }
    if (!left.some(x => x.what === "profiles")) done("profiles");
  }
  // The sign-in's own folder is empty by now, and goes before the one around it.
  for (const f of [...prepared, ...(mine ? homes : []), ...(s.resumes ? [s.resumes] : []), ...caches(cacheRoot(env)), faults(faultFolder(env))]) wipe(f);
  if (s.own && s.here) {
    const cases = of("program_files")[0];
    if (cases) {
      if (await s.own.clearPrograms(s.here.root)) {
        if (cases.path && stat(cases.path)) stays.push({ ...cases, why: "yours", says: "Local program copies you chose to keep", how: "Delete the copies when you no longer need them." });
        else gone.push(cases);
      }
      else leave("program_files", cases.says, "not_removed", "End the program check and try again.", cases.path);
    }
    const notes = s.own.clearNotes(env);
    others.push(...notes.left.filter(path => path !== cases?.path));
    for (const path of notes.stuck) leave("notes", "A note from rightnow", "not_removed", "It could not be deleted. Delete it yourself.", path);
    if (!notes.stuck.length) done("notes");
    for (const at of [s.here.python, dirname(s.here.root)]) try { removeEmpty(at); } catch { /* it still holds something, or it is a link to where the person moved it */ }
    if (pythons.some(p => gone.includes(p)) && stat(s.here.python)?.isDirectory() && !others.includes(s.here.python)) stays.push({ what: "other", says: "What is left beside that Python, such as notes about kits that used it", path: s.here.python, why: "yours", how: "Look at it yourself. Delete the folder if you use no kit.", ours: "notes beside its Python" });
  }
  gone.push(...of("settings").filter(g => mine || g.path === s.resumes?.dir));
  done("cache");
  for (const path of stuck) leave("settings", "A file of rightnow", "not_removed", "It could not be deleted. Delete it yourself.", path);
  for (const path of new Set(others)) if (stat(path) && !stays.some(x => x.path === path)) stays.push({ ...NOT_OURS, path });

  // The program goes last, and only once the rest is gone: until then it is what takes the rest away.
  const program = of("program")[0], lines = of("shell_line"), again = "Run this again.";
  let byHand = false;
  if (program && s.program) {
    if (left.length) leave("program", program.says, "not_removed", `It goes once the rest is gone. ${again}`, program.path);
    else try { for (const f of [...s.program.beside, s.program.path]) unlinkSync(f); gone.push(program); }
    catch { byHand = true; leave("program", program.says, "not_removed", `This user may not delete it. Type: ${platform === "win32" ? "" : "sudo "}${removeProgram(s.program, platform, env)}`, program.path); }
  }
  // Then what made its name work. While the program is here its line stays with it, and so it does where another program came into that folder in the meantime.
  const held = left.length > 0, needed = !held && s.path !== null && s.program !== null && besideProgram(s.program.path, s.program.beside)?.length !== 0;
  for (const g of lines) {
    const w = s.path?.windows;
    if (byHand) leave("shell_line", g.says, "not_removed", `${g.how}\nTake it out yourself once the program is gone.`, g.path);
    else if (held) leave("shell_line", g.says, "not_removed", w ? `It goes once the rest is gone. ${again}` : `It goes with the program. ${again}`, g.path);
    else if (needed) stays.push({ what: "shell_line", says: g.says, path: g.path!, why: "others_use_it", how: "Other programs in that folder need it.", ours: true });
    else if (w ? w.store.write(w.was, w.now) : takeLines(g.path!, s.path!.dir, env)) gone.push(g);
    else leave("shell_line", g.says, "not_removed", w ? `It could not be changed. ${ENTRY_BY_HAND()}` : `${g.how}\nIt could not be taken out. Take it out yourself.`, g.path);
  }

  // From here on the person may have no program of that name: what is said then works without it.
  const without = program !== undefined ? byHand || gone.includes(program) : !held && stays.some(x => x.what === "program" && (x.why === "its_own_tool" || x.why === "after_this"));
  const last = stays.map(x => without && x.then !== undefined ? { ...x, how: x.then } : x), seen = [...left, ...last];
  const other = seen.find(x => x.why === "not_this_one")?.path, still = [...new Set(seen.flatMap(x => x.ours === true ? [x.says[0]!.toLowerCase() + x.says.slice(1)] : x.ours ?? []))];
  return { command, data: { state: left.length ? "left" : "removed", ...told({ goes: [], stays: last }), gone: gone.map(went), left: left.map(bare) },
    text: [...gone.map(wentLine), ...(left.length ? ["", "This did not go", ...left.flatMap(item)] : []), ...(last.length ? ["", "This stays", ...last.flatMap(item)] : []),
      ...(gone.some(g => g.what === "agent") ? ["", "Start your agents again, so that they read it."] : []), "", still.length ? `Still here from rightnow: ${still.join(", ")}.` : other ? `${program ? "This copy of rightnow is gone." : "What this copy of rightnow kept here is gone."} Another program named rightnow is at ${shown(other)}.` : "rightnow is gone from this computer."].join("\n"),
    ...(left.length > 0 && { exit: "machine" as const, exitMeans: "Not all of it went. data.left says what and why." }) };
}

export const UNINSTALL_COMMAND: Command = {
  words: ["uninstall"],
  summary: "Leave RightNow: show all that rightnow put on this computer, then take it away after one yes. Kits stay unless you say --kits. It never ends a paid run.",
  params: [
    { name: "kits", type: "boolean", description: "Take the pulled kits away too, also those that were pulled into this folder or the home folder. One that a program uses, or that holds something else, stays." },
    { name: "dry-run", type: "boolean", description: "Show the list and take nothing away." },
  ],
  booleans: ["kits", "dry-run"],
  readOnly: false,
  changesMachine: true,
  shellOnly: true,
  run: (p, io) => uninstall(p, io),
};
