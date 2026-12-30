import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { childEnv, runChild } from "./core/child.ts";
import { homeFolder, removeEmpty } from "./core/files.ts";
import { startedHere } from "./kit/deploy-start.ts";
import { HOME_FILE, kitFolder, readHome } from "./kit/home.ts";
import { activeLock, liveDetached, LOCK, lockHeld, verifyRunning } from "./kit/local.ts";
import { ID, RELPATH, type KitFile } from "./kit/manifest.ts";
import { foldersAboveSafe, SELF } from "./kit/owner.ts";
import { MANIFEST_FILE, sha256File } from "./kit/pull.ts";
import { openKitFolders } from "./kit/readonly.ts";
import { localFolders, ownKitFolder } from "./kit/status.ts";
import { serveCache } from "./kit/uk.ts";

type Env = Record<string, string | undefined>;

/**
 * The kits that `rightnow kit pull` and `rightnow deploy` put into their own places, for `rightnow uninstall` (leave.ts). A kit
 * is ours file by file: each one stands in its own signed list. One that holds anything else, a file that was changed, a link,
 * or that a program uses now, stays whole. Only the files of that list are deleted, one by one, never a folder with what is in it.
 *
 * `rightnow kit pull RUN` without --dir puts the kit into the folder where it is typed, beside the person's own files. There a
 * kit is ours only with the home file that the pull wrote beside it, and nothing else in that folder is ever counted or touched.
 */
export type KitWhy = "in_use" | "not_seen" | "not_ours" | "changed" | "unread" | "held" | "a_copy" | "not_private" | "renamed";
export interface KitHere {
  dir: string;
  home: string;
  run: string;
  id: string;
  bytes: number;
  why: KitWhy | null;
  /** rightnow started it, so a start of it can need this program again. */
  started: boolean;
  /** `home` is a folder of the person's own, where they typed the pull. It always stays. */
  open?: true;
}

const there = (path: string) => { try { return lstatSync(path); } catch { return undefined; } };
/**
 * What rightnow itself writes at the top of a kit's folder and of a run's, by the exact names that kit/local.ts knows too: the
 * list and its signature, locks, logs, and what a check or a start keeps. Any other name that begins like these is not ours.
 */
const OWN_FILE = new RegExp(`^\\.rightnow-(?:(?:manifest|signature|engine|deploy|deploy-[A-Za-z0-9_-]{1,64}|verify\\.(?:model|posted|dispatch))\\.json|lock|run-[0-9a-f]{64}\\.lock|(?:serve|rollback|warm|verify)\\.log|verify\\.(?:pid|active|out|attempt|claim))(?:\\.takeover)?(?:(?:\\.[0-9a-f]{1,24}){1,2}\\.tmp)?$`);
/** A file that rightnow or Python writes beside the files of a kit. */
const beside = (rel: string): boolean => OWN_FILE.test(rel) || /(?:^|\/)__pycache__\/[^/]+\.pyc$/.test(rel);

/** The run that the kit's own list names. */
interface List { files: Map<string, KitFile>; run: string | null }
interface Inside { files: Map<string, number>; folders: string[]; strange: boolean }
/** What lies in a folder. No link is followed. */
function inside(dir: string, at = "", all: Inside = { files: new Map(), folders: [], strange: false }): Inside {
  for (const e of readdirSync(join(dir, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) { all.folders.push(rel); inside(dir, rel, all); }
    else if (e.isFile()) all.files.set(rel, lstatSync(join(dir, rel)).size);
    else all.strange = true;
  }
  return all;
}

function listOf(dir: string, id: string): List | null {
  try {
    const path = join(dir, MANIFEST_FILE), st = lstatSync(path);
    if (!st.isFile() || st.size > 2 ** 25) return null;
    const m = JSON.parse(readFileSync(path, "utf8")) as { kit_id?: unknown; run_id?: unknown; files?: unknown };
    if (m.kit_id !== id || !Array.isArray(m.files) || !m.files.every((f: Partial<KitFile> | null) => typeof f?.path === "string" && RELPATH.test(f.path) && typeof f.sha256 === "string" && typeof f.bytes === "number")) return null;
    return { files: new Map((m.files as KitFile[]).map(f => [f.path, f])), run: typeof m.run_id === "string" && ID.test(m.run_id) ? m.run_id : null };
  } catch { return null; }
}

function look(dir: string, id: string): { why: KitWhy | null; bytes: number; found: Inside | null; list: Map<string, KitFile>; run: string | null } {
  const { files: list, run } = listOf(dir, id) ?? { files: new Map<string, KitFile>(), run: null };
  try {
    const found = inside(dir), bytes = [...found.files.values()].reduce((n, b) => n + b, 0);
    const known = new Set([...list.keys()].flatMap(path => path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))));
    const why = !list.size ? "unread" as const
      : found.strange || [...found.files.keys()].some(f => !list.has(f) && !beside(f)) || found.folders.some(f => !known.has(f) && basename(f) !== "__pycache__") ? "not_ours" as const
        : [...list.values()].some(f => found.files.has(f.path) && found.files.get(f.path) !== f.bytes) ? "changed" as const : null;
    return { why, bytes, found, list, run };
  } catch { return { why: "unread", bytes: 0, found: null, list, run }; }
}

/** The path without any link in it, or as it is where nothing is there. */
export const real = (path: string): string => { try { return realpathSync(path); } catch { return path; } };
/** What the person must check before the first kit goes. Linux and a Mac are asked, and Windows does not move a folder in use. */
export const kitWarning = (platform: string): string => ["linux", "darwin", "win32"].includes(platform)
  ? "First end what rightnow cannot see: a program that uses a kit from a container, another account or another computer, or one that has already read the kit into memory."
  : "rightnow cannot see here whether another program uses a kit. End what serves from it first.";

const USES_MS = 5_000;
/** What Linux tells of the programs that run. Each call fails as the file system does. */
export interface Proc { list(at: string): string[]; read(at: string): string; link(at: string): string; owner(at: string): number }
const PROC: Proc = { list: at => readdirSync(at), read: at => readFileSync(at, "utf8"), link: at => readlinkSync(at), owner: at => lstatSync(at).uid };
/** The places that programs work in or hold open, and the words that they were started with. `unseen`: a program of this user did not tell all of it, or the time was over. */
export interface Programs { places: ReadonlySet<string>; words: ReadonlySet<string>; unseen: boolean }
/** The programs that started this very command, one after the other: a shell or a coding agent has whatever was typed in its own words. */
export function startersOf(parent: (pid: number) => number | undefined, me = process.pid): ReadonlySet<number> {
  const all = new Set<number>();
  for (let pid = parent(me); pid !== undefined && pid > 1 && pid !== me && !all.has(pid); pid = parent(pid)) all.add(pid);
  return all;
}
/** The number behind the name, which stands in brackets and can hold any sign. */
const parentIn = (stat: string): number | undefined => { const n = Number(stat.slice(stat.lastIndexOf(")") + 1).trim().split(" ")[1]); return Number.isSafeInteger(n) ? n : undefined; };
/** Reads every program but this one. None is asked, stopped or signalled. What another user's program does not tell stays unknown, and the person is told to check it (kitWarning). */
export function programsHere(proc: Proc = PROC, me = process.getuid?.(), limitMs = USES_MS): Programs {
  const places = new Set<string>(), words = new Set<string>(), until = performance.now() + limitMs;
  let unseen = false, mine = true, told = false;
  // A program that has ended uses nothing, also while the system still counts it. Only "no such program" says so: another failure of the read says nothing.
  const ended = (at: string): boolean => { try { const s = proc.read(`${at}/stat`); return /^\s*[ZXx]\b/.test(s.slice(s.lastIndexOf(")") + 1)); } catch (e) { return ["ENOENT", "ESRCH"].includes((e as NodeJS.ErrnoException).code ?? ""); } };
  const ask = <T>(at: () => T, none: T): T => { try { return at(); } catch (e) { if (mine && !["ENOENT", "ESRCH", ...(told ? ["EACCES", "EPERM"] : [])].includes((e as NodeJS.ErrnoException).code ?? "")) unseen = true; return none; } };
  const starters = startersOf(pid => { try { return parentIn(proc.read(`/proc/${pid}/stat`)); } catch { return undefined; } });
  let pids: string[];
  try { pids = proc.list("/proc").filter(n => /^\d+$/.test(n) && Number(n) !== process.pid); } catch { return { places, words, unseen: true }; }
  for (const pid of pids) {
    if (performance.now() > until) return { places, words, unseen: true };
    const at = `/proc/${pid}`;
    mine = true;
    told = false;
    const before = unseen;
    const owner = ask(() => proc.owner(at), null);
    if (owner === null) continue;
    mine = owner === me;
    const line = ask(() => proc.read(`${at}/cmdline`), "");
    if (!starters.has(Number(pid))) for (const word of line.split("\0")) words.add(word);
    // Every login has a few programs of this user whose places the system hides (of ssh, of the session). Their words are read, and
    // hiding the rest says nothing of a kit. Else no kit would ever go on a computer that somebody is signed in to.
    told = line !== "";
    places.add(ask(() => proc.link(`${at}/cwd`), ""));
    for (const n of ask(() => proc.list(`${at}/fd`), [])) places.add(ask(() => proc.link(`${at}/fd/${n}`), ""));
    const maps = ask(() => proc.read(`${at}/maps`), "");
    for (let i = maps.indexOf("/"), end = 0; i >= 0; i = maps.indexOf("/", end)) { end = maps.indexOf("\n", i); if (end < 0) end = maps.length; places.add(maps.slice(i, end)); }
    if (unseen && !before && ended(at)) unseen = false;
  }
  return { places, words, unseen };
}
/** One look at the programs for all the kits of a list, made when the first kit needs it. Linux alone has it, the others are asked by `Uses`. */
export type Look = () => Programs | null;
export const lookOnce = (look: () => Programs = programsHere): Look => { let had: Programs | null = null; return () => process.platform === "linux" || look !== programsHere ? had ??= look() : null; };
/** A program is started with a kit's file by its whole path or by one from another folder. The kit's own folder stands in both. */
const startedWith = (dir: string): ((text: string) => boolean) => {
  const name = new RegExp(`(?:^|[^A-Za-z0-9_-])${basename(dir).replace(/[^A-Za-z0-9_-]/g, "\\$&")}(?![A-Za-z0-9_-])`, "i");
  return text => name.test(text);
};
function programUses(k: Pick<KitHere, "dir" | "home" | "open">, now: Programs | null): boolean | null {
  if (now === null) return false;
  const all = [...new Set((k.open ? [k.dir] : [k.dir, k.home]).flatMap(p => [p, real(p)]))], names = (text: string): boolean => all.some(p => text.includes(p)), started = startedWith(k.dir);
  for (const at of now.places) if (names(at)) return true;
  for (const word of now.words) if (names(word) || started(word)) return true;
  return now.unseen ? null : false;
}
/** Whether another program works in this folder, has a file of it open or was started with one. Null: the system gave no answer in time. */
export type Uses = (dir: string) => Promise<boolean | null>;
const LSOF = "/usr/sbin/lsof", PS = "/bin/ps";
/** The programs that were started with something of a kit, out of lines that begin with a number and its parent's. A list without this process is none. */
function inLines(out: string, dir: string): boolean | null {
  const all = out.split("\n").flatMap(l => { const m = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(l.trimEnd()); return m ? [{ pid: Number(m[1]), parent: Number(m[2]), text: m[3]! }] : []; }), started = startedWith(dir);
  const parents = new Map(all.map(p => [p.pid, p.parent])), starters = startersOf(pid => parents.get(pid));
  return parents.has(process.pid) ? all.some(p => p.pid !== process.pid && !starters.has(p.pid) && started(p.text)) : null;
}
/**
 * The same question on a Mac, to the system's own program and for this one folder. It is asked for this process too, which it
 * always finds: it ends with the same code when nothing is open and when it failed, so an answer without this process is none.
 * It prints numbers of processes alone. A file that a program has read and closed is seen by the words it was started with,
 * and those go no further than here.
 */
export async function macUses(dir: string, run: typeof runChild = runChild): Promise<boolean | null> {
  const o = { timeoutMs: USES_MS, cwd: "/", env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LC_ALL: "C" } };
  const r = await run([LSOF, "-nP", "-Fp", "-p", String(process.pid), "+D", dir], o);
  const pids = r.code === null ? [] : r.out.split("\n").filter(l => /^p\d+$/.test(l)).map(l => Number(l.slice(1)));
  if (pids.some(pid => pid !== process.pid)) return true;
  if (!pids.length) return null;
  const all = await run([PS, "-axww", "-o", "pid=", "-o", "ppid=", "-o", "command="], o);
  return all.code === 0 ? inLines(all.out, dir) : null;
}
/**
 * The same question on Windows, which keeps a folder that a program works in but not a file that it has read. Its list of
 * programs is read once for all the kits of a look, hidden, and it goes no further than here. Another account's program shows no words.
 */
export function windowsUses(run: typeof runChild = runChild): Uses {
  const host = join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0");
  // A parent PowerShell 7 may name modules that Windows PowerShell cannot load.
  const env = Object.fromEntries(Object.entries(childEnv()).filter(([name]) => name.toUpperCase() !== "PSMODULEPATH"));
  let list: Promise<string | null> | undefined;
  const read = async (): Promise<string | null> => {
    const r = await run([join(host, "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", LIST], { timeoutMs: LIST_MS, env: { ...env, PSModulePath: join(host, "Modules") } });
    return r.code === 0 ? r.out : null;
  };
  return async dir => { const out = await (list ??= read()); return out === null ? null : inLines(out, dir); };
}
/** Windows PowerShell alone takes seconds to start on a busy computer. */
const LIST_MS = 20_000, LIST = "$ErrorActionPreference = 'Stop'; Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, $_.ExecutablePath, ($_.CommandLine -replace '\\s+', ' ') }";
/** Asks for each kit that could go, some at a time. One in use stays, and so does one that nothing is known about. */
export async function seenInUse(kits: readonly KitHere[], uses: Uses | null): Promise<void> {
  const open = uses ? kits.filter(k => k.why === null) : [];
  for (let i = 0; i < open.length; i += 4) await Promise.all(open.slice(i, i + 4).map(async k => { k.why = whyUsed(await uses!(k.dir)); }));
}
const whyUsed = (seen: boolean | null): KitWhy | null => seen === null ? "not_seen" : seen ? "in_use" : null;

function used(k: Pick<KitHere, "dir" | "home" | "run" | "id" | "open">, env: Env, now: Look): KitWhy | null {
  const locked = [k.dir, k.home].some(at => activeLock(join(at, LOCK)));
  return whyUsed(locked || startedHere(k.home, k.run) !== null || startedHere(k.dir, k.run) !== null || liveDetached(k.id, env) !== null || verifyRunning({ manifest: { kit_id: k.id } }, env) || programUses(k, now()));
}

const folders = (at: string): string[] => { try { return lstatSync(at).isDirectory() ? readdirSync(at, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() : []; } catch { return []; } };
/** The folder of a run as a pull makes it: its name is the run's, and its own file says the same. */
function isHome(home: string, run: string): boolean {
  try { return ID.test(run) && readHome(home, "lookup")?.run_id === run; } catch { return false; }
}
/** The home file that a pull wrote into a folder of the person's own. */
function homeIn(at: string): ReturnType<typeof readHome> {
  try { return readHome(at, "lookup"); } catch { return null; }
}
const startedIn = (k: Pick<KitHere, "dir" | "home" | "id">, env: Env): boolean =>
  [k.dir, k.home].some(at => { try { return readdirSync(at).some(n => n.startsWith(".rightnow-deploy") || n === ".rightnow-serve.log"); } catch { return false; } })
    || there(dirname(serveCache(k.id, "serve", env))) !== undefined;

/** The links in a folder. None is followed. */
const linksIn = (at: string): string[] => { try { return lstatSync(at).isDirectory() ? readdirSync(at).filter(n => there(join(at, n))?.isSymbolicLink()).sort() : []; } catch { return []; } };
/** The kits below `root`. `strange`: a run's folder whose own file does not read, so nothing in it is touched. `links`: a link where kits are looked for, as after a move to another disk. */
export function kitsIn(root: string, env: Env, now: Look = lookOnce()): { kits: KitHere[]; strange: string[]; links: string[] } {
  const kits: KitHere[] = [], strange: string[] = [], links = there(root)?.isSymbolicLink() ? [root] : linksIn(root).map(n => join(root, n)).filter(at => there(join(at, HOME_FILE)));
  for (const run of folders(root)) {
    const home = join(root, run);
    if (!isHome(home, run)) { if (there(join(home, HOME_FILE))) strange.push(home); continue; }
    links.push(...linksIn(home).filter(kitFolder).map(n => join(home, n)));
    for (const name of folders(home).filter(kitFolder)) {
      const k = { dir: join(home, name), home, run, id: name.slice(4) }, { why, bytes } = look(k.dir, k.id);
      kits.push({ ...k, bytes, why: !ownKitFolder(k.dir, env) ? "not_private" : why ?? used(k, env, now), started: startedIn(k, env) });
    }
  }
  return { kits, strange, links };
}

/**
 * The kits that a pull without --dir put beside the person's own files: in the folder where they are now, in their home folder,
 * where a new terminal opens, and in each folder that `rightnow kit status` finds by itself. `known`: what kitsIn has already.
 */
export function kitsAround(env: Env, cwd: string, known: readonly KitHere[], now: Look = lookOnce()): { kits: KitHere[]; links: string[]; noted: string[] } {
  const kits: KitHere[] = [], links: string[] = [], have = new Set(known.map(k => real(k.dir))), here = real(cwd), home = real(homeFolder(env));
  const places = [here, ...(kitFolder(basename(here)) ? [dirname(here)] : []), home, join(home, "rightnow")];
  const noted: string[] = [];
  try {
    for (const dir of localFolders(env, here)) {
      noted.push(dir);
      if (kitFolder(basename(dir))) places.push(dirname(dir));
    }
  } catch { /* the notes of kits do not read here */ }
  for (const at of new Set(places)) {
    const st = there(at);
    // A pull writes into no folder that somebody else can change, and none is read here.
    if (!st?.isDirectory() || st.isSymbolicLink() || !foldersAboveSafe(at, SELF)) continue;
    const selection = homeIn(at);
    links.push(...linksIn(at).filter(n => selection?.current === n || selection?.previous === n).map(n => join(at, n)));
    for (const name of folders(at).filter(kitFolder)) {
      const dir = join(at, name), id = name.slice(4);
      // A folder of the person's own can have such a name too. Ours holds its list, or the home file names it.
      if (have.has(dir) || !(there(join(dir, MANIFEST_FILE)) || selection?.current === name || selection?.previous === name)) continue;
      have.add(dir);
      const { why, bytes, run } = look(dir, id), k = { dir, home: at, run: run ?? selection?.run_id ?? "", id, open: true as const };
      kits.push({ ...k, bytes, why: !ownKitFolder(dir, env) ? "not_private" : why ?? (selection === null ? "a_copy" : used(k, env, now)), started: startedIn(k, env) });
    }
  }
  return { kits, links, noted: noted.filter(dir => !have.has(dir)) };
}

/** Why a kit still stands, and where it lies now. */
export interface KitLeft { why: KitWhy; path: string }
/**
 * Windows moves no folder with an open file in it. So a kit that a program holds is found before anything of it is gone: its
 * folder takes another name and gets its own back. A program that looks into new folders can hold it on the way back for a moment.
 */
export async function movesHere(dir: string, move: (from: string, to: string) => void = renameSync, waitMs = 200): Promise<KitLeft | null> {
  const aside = `${dir}.leaving`;
  try { move(dir, aside); } catch { return { why: there(dir) ? "in_use" : "held", path: dir }; }
  for (let left = 10; left > 0; left--) {
    try { move(aside, dir); return null; } catch { await Bun.sleep(waitMs); }
  }
  return there(aside) ? { why: "renamed", path: aside } : { why: "held", path: dir };
}
/** Deletes these files and then these folders of a kit, all by their names in it. Each folder on the way has to be a real one, so nothing goes through a link. */
export function takeFiles(dir: string, files: readonly string[], folders: readonly string[]): boolean {
  const straight = (rel: string): boolean => rel.split("/").every((_, i, all) => there(join(dir, ...all.slice(0, i)))?.isDirectory() === true);
  try {
    // The signed list goes last: a kit that is half gone is still known by it.
    for (const f of [...files].sort((a, b) => Number(a === MANIFEST_FILE) - Number(b === MANIFEST_FILE))) { if (!straight(f)) return false; unlinkSync(join(dir, f)); }
    for (const f of [...folders].sort((a, b) => b.length - a.length)) { if (!straight(f)) return false; removeEmpty(join(dir, f)); }
    removeEmpty(dir);
    return true;
  } catch { return false; }
}
/** Windows deletes no file that runs and lets nobody write into it, and moving the folder does not show that. So each file is opened for writing and closed again, before the first one goes. */
const runsHere = (dir: string, files: readonly string[]): boolean => files.some(f => { try { closeSync(openSync(join(dir, f), "r+")); return false; } catch (e) { return (e as NodeJS.ErrnoException).code === "EBUSY"; } });
/** Takes one kit away. It is looked at again first, now file by file with its digest. `uses`: how this system is asked what uses it. Null: it is gone. */
export async function takeKit(k: KitHere, env: Env, uses: Uses | null, now: Look = lookOnce()): Promise<KitLeft | null> {
  const stays = (why: KitWhy): KitLeft => ({ why, path: k.dir }), { why, found, list } = look(k.dir, k.id);
  if (why !== null || !found) return stays(why ?? "unread");
  if (k.open ? homeIn(k.home) === null : !isHome(k.home, k.run)) return stays(k.open ? "a_copy" : "unread");
  for (const f of list.values()) if (found.files.has(f.path) && await sha256File(join(k.dir, f.path)).catch(() => "") !== f.sha256) return stays("changed");
  // Asked after the digests, which take minutes for a large kit.
  const seen = uses ? whyUsed(await uses(k.dir)) : null;
  if (seen) return stays(seen);
  const by = used(k, env, now);
  if (by) return stays(by);
  if (process.platform === "win32" && runsHere(k.dir, [...found.files.keys()])) return stays("in_use");
  const held = process.platform === "win32" ? await movesHere(k.dir) : null;
  if (held) return held;
  // The digests of a large kit take minutes, so this is asked again, and nothing waits between it and the first file.
  if (!ownKitFolder(k.dir, env)) return stays("not_private");
  openKitFolders(k.dir);
  return takeFiles(k.dir, [...found.files.keys()], found.folders) ? null : stays("held");
}

/** What a pull writes beside the kits, by its whole name. */
const PULL_NOTE = /^(?:rightnow-kit\.json|\.rightnow-kit\.json\.(?:lock|[0-9]{1,10}\.tmp)|\.kit-[A-Za-z0-9._-]+\.(?:tar\.partial|pull\.lock))$/;
/** The folder of a run, once no kit is in it. What is not ours stays, and the folder with it. A folder of the person's own stays always: only our notes go out of it. */
export function takeHome({ home, run, open }: Pick<KitHere, "home" | "run" | "open">, env: Env): void {
  if (open) {
    try {
      const all = readdirSync(home), started = [".rightnow-deploy.json", `.rightnow-deploy-${run}.json`, ".rightnow-serve.log"];
      if (all.some(n => kitFolder(n) && (there(join(home, n))?.isSymbolicLink() || there(join(home, n, MANIFEST_FILE))))) return;
      for (const n of all) {
        const at = join(home, n), st = there(at);
        if (!st?.isFile() || !(PULL_NOTE.test(n) || started.includes(n))) continue;
        // Another pull can work here right now, and one that just began has not written its number yet.
        if (n.endsWith("lock") && (Date.now() - st.mtimeMs < 10_000 || lockHeld(readFileSync(at, "utf8"), process.pid, false, at))) continue;
        unlinkSync(at);
      }
      if (home === join(real(homeFolder(env)), "rightnow")) removeEmpty(home);
    } catch { /* a note that does not go harms nothing */ }
    return;
  }
  if (folders(home).length) return;
  try {
    const all = readdirSync(home);
    // A download that was cut short, or a pull that ended, leaves a file of ours here too.
    if (!all.every(n => (PULL_NOTE.test(n) || OWN_FILE.test(n)) && lstatSync(join(home, n)).isFile())) return;
    for (const n of all) unlinkSync(join(home, n));
    rmdirSync(home);
    removeEmpty(dirname(home));
  } catch { /* the folder above holds other runs, or something of the person's */ }
}
