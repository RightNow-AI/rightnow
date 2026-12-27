import { closeSync, constants, fchmodSync, fchownSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix, win32 } from "node:path";
import type { McpEntry } from "../core/output.ts";
import { alive, renameInto, type SetupSystem } from "./agent.ts";

/**
 * RightNow's one entry in the settings file of a coding agent: found, put in, renewed and taken away. `rightnow setup` writes
 * with it, doctor reads with it, so both mean the same thing by "our entry".
 *
 * - Only the entry named rightnow in the agent's own list of servers is ever changed. Every other byte of the file stays, and
 *   what would come out is read once more before it is written: with our entry left out it has to say what the file said before.
 * - The entry holds the program and its one word, mcp. No key, no sign-in, no address.
 * - An entry counts as ours only in a form that rightnow itself prints. One with a word more or less is the person's: it is kept.
 * - A file that is a link or has a second name, that another account owns or everybody may write, that is no text, too large or
 *   not plain JSON or TOML (JSON with comments too) is left alone, and so is one that changed since the person saw the plan.
 * - What comes back about a file is a closed word. Nothing that stands in it is ever shown or handed on.
 */

type Server = { type?: "stdio"; command: string; args: string[]; env?: Record<string, string> };
type Where = Pick<SetupSystem, "home" | "env" | "platform" | "which" | "exists">;

/** Why a file was left as it is. */
export const WHYS = ["link", "others", "not_a_file", "too_large", "unreadable", "not_plain", "own_entry", "changed", "not_writable", "disk_full", "not_written", "not_installed"] as const;
export type Why = (typeof WHYS)[number];

export interface AgentFile {
  name: string;
  /** Its command, where one found on PATH says that the agent is on this computer. null: only read, never written. */
  command: string | null;
  folder(sys: Where): string;
  file: string;
  /** The member that holds its servers. */
  list: string;
  toml?: true;
  /** Its servers say how they talk. */
  typed?: true;
}

const full = (sys: Where, path: string | undefined): string | null => path && (sys.platform === "win32" ? win32 : posix).isAbsolute(path) ? path : null;
/** Where the programs of a desktop keep a user's settings. */
const settings = (sys: Where): string => sys.platform === "win32" ? full(sys, sys.env.APPDATA) ?? join(sys.home, "AppData", "Roaming")
  : sys.platform === "darwin" ? join(sys.home, "Library", "Application Support") : full(sys, sys.env.XDG_CONFIG_HOME) ?? join(sys.home, ".config");

/** The agents whose settings take an entry, each as data: its own documents name the file and the list. */
export const AGENT_FILES: readonly AgentFile[] = [
  { name: "Codex", command: "codex", folder: sys => full(sys, sys.env.CODEX_HOME) ?? join(sys.home, ".codex"), file: "config.toml", list: "mcp_servers", toml: true },
  { name: "Cursor", command: "cursor", folder: sys => join(sys.home, ".cursor"), file: "mcp.json", list: "mcpServers" },
  { name: "VS Code", command: "code", folder: sys => join(settings(sys), "Code", "User"), file: "mcp.json", list: "servers", typed: true },
  // Claude Code has the skill and drives the command itself, and the desktop program is no coding agent. An entry there is the person's own.
  { name: "Claude Code", command: null, folder: sys => full(sys, sys.env.CLAUDE_CONFIG_DIR) ?? sys.home, file: ".claude.json", list: "mcpServers" },
  { name: "Claude Desktop", command: null, folder: sys => join(settings(sys), "Claude"), file: "claude_desktop_config.json", list: "mcpServers" },
];
export const agentPath = (a: AgentFile, sys: Where): string => join(a.folder(sys), a.file);

/**
 * Whether the agent is on this computer: its folder, or its command. A Windows program that WSL lends to Linux and the
 * helper that an editor puts on a server it reaches from afar are no agent of this computer: they read their settings elsewhere.
 */
export function agentHere(a: AgentFile, sys: Where): boolean {
  if (a.command === null) return false;
  if (sys.exists(a.folder(sys))) return true;
  const at = sys.which(a.command);
  return at !== null && !(sys.platform === "linux" && /^\/mnt\/[a-z]\//i.test(at)) && !/[\\/]\.(?:vscode|cursor)-server[^\\/]*[\\/]/.test(at);
}

const MODES = ["--version-only", "--plan-only", "--read-only", "--all"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const NO_LOOK = "NoDefaultCurrentDirectoryInExePath";

/** The old form for Windows: it goes through cmd, and an agent with a window of its own gets a black one beside it. */
export function oldForm(v: unknown): boolean {
  if (!isObject(v) || typeof v.command !== "string" || !Array.isArray(v.args)) return false;
  const words = v.args.map(String), at = words.findIndex(w => /^\/c$/i.test(w));
  return /^(?:.*[\\/])?cmd(?:\.exe)?$/i.test(v.command) && at >= 0 && /^rightnow(?:\.cmd)?$/i.test(words[at + 1] ?? "") && words[at + 2] === "mcp";
}
/** The entry in exactly a form that `rightnow mcp --config` prints or printed, with the usual list of tools. null: it is somebody's own. */
function ours(v: unknown): Server | null {
  if (!isObject(v) || Object.keys(v).some(k => !["type", "command", "args", "env"].includes(k)) || (v.type !== undefined && v.type !== "stdio")) return null;
  const { command, args, env } = v;
  if (typeof command !== "string" || !Array.isArray(args) || !args.every(a => typeof a === "string")) return null;
  if (env !== undefined && !(isObject(env) && Object.keys(env).length === 1 && env[NO_LOOK] === "1")) return null;
  const words = JSON.stringify(args);
  const plain = words === '["mcp"]' && env === undefined && (command === "rightnow" || (/^(?:\/|[A-Za-z]:[\\/])/.test(command) && /[\\/]rightnow(?:\.exe)?$/.test(command)));
  return plain || (command === "cmd" && words === '["/d","/c","rightnow","mcp"]') ? v as unknown as Server : null;
}
/** The word that `rightnow mcp --config` takes for an entry with another list of tools, so that a renewed one has the same. */
export const narrowed = (v: unknown): string | null => isObject(v) && Array.isArray(v.args) ? MODES.find(m => (v.args as unknown[]).includes(m)) ?? null : null;

const same = (a: Server, b: Server): boolean => a.command === b.command && JSON.stringify(a.args) === JSON.stringify(b.args) && JSON.stringify(a.env ?? {}) === JSON.stringify(b.env ?? {});

// The file.

/** A settings file is a page of text. One this large is no file that a person keeps. */
const MOST = 1 << 20;
/** Claude Code keeps its history in the file that holds its servers, and doctor only reads it. */
const MOST_READ = 32 << 20;

export interface Seen { bytes: Buffer; text: string; mode: number; uid: number; gid: number }

/** The file as it is, null where there is none, or the word that says why it is not read. A link is never followed, a pipe never waited on. */
export function look(path: string, platform: string, most = MOST, writes = true): Seen | null | Why {
  const closed = (s: { uid: number; mode: number }): boolean => writes && platform !== "win32" && (s.uid !== process.getuid?.() || (s.mode & 0o002) !== 0);
  let fd: number;
  try {
    const dir = lstatSync(dirname(path));
    if (writes && dir.isSymbolicLink()) return "link";
    if (!dir.isDirectory() && !dir.isSymbolicLink()) return "not_a_file";
    if (closed(dir)) return "others";
    const at = lstatSync(path);
    if (at.isSymbolicLink()) return "link";
    if (!at.isFile()) return "not_a_file";
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOENT" ? null : code === "ENOTDIR" ? "not_a_file" : code === "ELOOP" ? "link" : "unreadable";
  }
  try {
    const s = fstatSync(fd);
    if (!s.isFile()) return "not_a_file";
    if (writes && s.nlink > 1) return "link";
    if (closed(s)) return "others";
    if (s.size > most) return "too_large";
    // One byte more than is allowed: a file that grows while it is read is too large as well.
    const all = Buffer.alloc(Math.min(most, s.size + 4096) + 1);
    let n = 0;
    for (let got; n < all.length && (got = readSync(fd, all, n, all.length - n, null)) > 0;) n += got;
    if (n === all.length) return n > most ? "too_large" : "changed";
    const bytes = all.subarray(0, n);
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.includes("\0") ? "not_plain" : { bytes, text, mode: s.mode & 0o777, uid: s.uid, gid: s.gid };
  } catch (e) {
    return e instanceof TypeError ? "not_plain" : "unreadable";
  } finally {
    closeSync(fd);
  }
}

// JSON, by its places in the text. Every text here was read as JSON first, so it is well formed.

interface Member { key: string; from: number; value: number; to: number }
interface Members { open: number; close: number; all: Member[] }
const space = (t: string, i: number): number => { while (i < t.length && " \t\r\n\uFEFF".includes(t[i]!)) i++; return i; };
const stringEnd = (t: string, i: number): number => { for (i++; t[i] !== '"'; i++) if (t[i] === "\\") i++; return i + 1; };
function valueEnd(t: string, i: number): number {
  if (t[i] === '"') return stringEnd(t, i);
  if (t[i] !== "{" && t[i] !== "[") { while (i < t.length && !" \t\r\n,}]".includes(t[i]!)) i++; return i; }
  for (let deep = 0; i < t.length; i++) {
    if (t[i] === '"') i = stringEnd(t, i) - 1;
    else if (t[i] === "{" || t[i] === "[") deep++;
    else if ((t[i] === "}" || t[i] === "]") && --deep === 0) return i + 1;
  }
  return i;
}
function members(t: string, open: number): Members {
  const all: Member[] = [];
  let i = space(t, open + 1);
  while (t[i] === '"') {
    const from = i, end = stringEnd(t, i), value = space(t, space(t, end) + 1), to = valueEnd(t, value);
    all.push({ key: JSON.parse(t.slice(from, end)) as string, from, value, to });
    i = space(t, to);
    if (t[i] === ",") i = space(t, i + 1);
  }
  return { open, close: i, all };
}

const nlOf = (t: string): string => t.includes("\r\n") ? "\r\n" : "\n";
/** What stands before a member on its line, when nothing else does. */
const before = (t: string, at: number): string | null => /(?:^|\n)([ \t]*)$/.exec(t.slice(0, at))?.[1] ?? null;

/** `"key": value` as the last member of the object at `o`, in the way in which the file is written. */
function putIn(t: string, o: Members, key: string, value: unknown): string {
  const nl = nlOf(t), last = o.all.at(-1), own = last ? before(t, last.from) : null;
  if (last && own === null) return t.slice(0, last.to) + `, ${JSON.stringify(key)}: ${JSON.stringify(value)}` + t.slice(last.to);
  const line = /^[ \t]*/.exec(t.slice(t.lastIndexOf("\n", o.open) + 1))![0];
  const step = own !== null && own.length > line.length && own.startsWith(line) ? own.slice(line.length) : "  ", indent = own ?? line + step;
  const member = `${nl}${indent}${JSON.stringify(key)}: ${JSON.stringify(value, null, step).split("\n").join(nl + indent)}`;
  // An empty list gets its bracket on a line of its own. In every other case nothing is touched but the place behind the last member.
  return last ? t.slice(0, last.to) + "," + member + t.slice(last.to) : t.slice(0, o.open + 1) + member + nl + line + t.slice(o.close);
}
function takeOut(t: string, o: Members, m: Member): string {
  const at = o.all.indexOf(m), next = o.all[at + 1];
  if (at > 0) return t.slice(0, o.all[at - 1]!.to) + t.slice(m.to);
  return next ? t.slice(0, m.from) + t.slice(next.from) : t.slice(0, o.open + 1) + t.slice(o.close);
}

// TOML: our entry is a table of its own at the end, under a line that says whose it is.

const TOML_HEAD = "[mcp_servers.rightnow]", TOML_MARK = "# Written by rightnow setup. Back again: rightnow setup --remove";
export const tomlEntry = (s: Server, nl = "\n"): string => [TOML_HEAD, `command = ${JSON.stringify(s.command)}`, `args = [${s.args.map(a => JSON.stringify(a)).join(", ")}]`,
  ...(s.env?.[NO_LOOK] === "1" ? [`env = { ${NO_LOOK} = "1" }`] : [])].join(nl);
/** Where our table stands: only one whose lines are exactly those that we write, once. */
function tomlPlace(t: string, s: Server): { from: number; to: number } | null {
  const nl = nlOf(t), own = tomlEntry(s, nl), at = t.indexOf(own);
  if (at < 0 || t.indexOf(TOML_HEAD, at + 1) >= 0 || (at > 0 && t[at - 1] !== "\n")) return null;
  const end = at + own.length, rest = t.slice(end);
  if (rest !== "" && !rest.startsWith(nl)) return null;
  // Whatever follows belongs to another table. A line of this one that we did not write makes it the person's.
  const next = rest.split(nl).find(l => l.trim() !== "" && !l.trimStart().startsWith("#"));
  if (next !== undefined && !next.trimStart().startsWith("[")) return null;
  const mark = TOML_MARK + nl;
  return { from: t.endsWith(mark, at) ? at - mark.length : at, to: end + (rest === "" ? 0 : nl.length) };
}
function tomlOut(t: string, at: { from: number; to: number }): string {
  const nl = nlOf(t), head = t.slice(0, at.from), tail = t.slice(at.to);
  const bare = head.endsWith(nl) ? head.slice(0, -nl.length) : head;
  // The line end before our table is ours, unless it is what keeps the next line apart from the last one.
  return (tail === "" || bare === "" || bare.endsWith(nl) ? bare : head) + tail;
}

type Doc = Record<string, unknown>;
const parsed = (a: AgentFile, text: string): Doc | null => {
  try {
    const doc: unknown = a.toml ? Bun.TOML.parse(text) : JSON.parse(text.replace(/^\uFEFF/, ""));
    return isObject(doc) ? doc : null;
  } catch { return null; }
};
/** What the file says beside our entry. A list that is only there for it counts as none. */
const beside = (a: AgentFile, doc: Doc): Doc => {
  const { [a.list]: list, ...rest } = doc;
  if (!isObject(list)) return doc;
  const { rightnow: _, ...others } = list;
  return Object.keys(others).length ? { ...rest, [a.list]: others } : rest;
};

export interface EntryPlan {
  agent: string;
  path: string;
  /** planned: it would be written as change says. already: nothing to do. absent: no entry there. kept: left alone, and why. */
  state: "planned" | "already" | "absent" | "kept";
  change?: "create" | "add" | "renew" | "take" | "delete";
  why?: Why;
  /** The entry that stands there is in the old form for Windows, and it is the person's own: the word it has for fewer tools. */
  old?: { mode: string | null };
  /** Our entry alone, as this file writes it. */
  block?: string;
  seen: Seen | null;
  after: string | null;
}

/** What setup would do with one agent's file. It reads that file alone and changes nothing. */
export function planEntry(a: AgentFile, sys: Where, want: McpEntry["mcpServers"]["rightnow"] | null): EntryPlan {
  const path = agentPath(a, sys), seen = look(path, sys.platform);
  const server: Server | null = want && { ...(a.typed && { type: "stdio" as const }), ...want };
  const base = { agent: a.name, path, seen: typeof seen === "string" ? null : seen, after: null,
    ...(server && { block: a.toml ? tomlEntry(server) : JSON.stringify({ [a.list]: { rightnow: server } }, null, 2) }) };
  const kept = (why: Why, old?: EntryPlan["old"]): EntryPlan => ({ ...base, state: "kept", why, ...(old && { old }) });
  if (typeof seen === "string") return kept(seen);
  const whole = (s: Server, nl = "\n"): string => a.toml ? `${TOML_MARK}${nl}${tomlEntry(s, nl)}${nl}` : JSON.stringify({ [a.list]: { rightnow: s } }, null, 2).split("\n").join(nl) + nl;
  if (seen === null || seen.bytes.length === 0) return server ? { ...base, state: "planned", change: "create", after: whole(server) } : { ...base, state: "absent" };

  const text = seen.text, doc = parsed(a, text);
  // Nothing of ours in a file that never says our name, whatever else it holds.
  if (!server && !text.includes("rightnow")) return { ...base, state: "absent" };
  if (!doc) return kept("not_plain");
  const list = doc[a.list], there = isObject(list) && Object.hasOwn(list, "rightnow") ? list.rightnow : undefined;
  if (list !== undefined && !isObject(list)) return kept("not_plain");
  let at: Members | null = null, inside: Members | null = null, mine: Member | undefined;
  if (!a.toml) {
    at = members(text, space(text, 0));
    const lists = at.all.filter(m => m.key === a.list);
    inside = lists[0] ? members(text, lists[0].value) : null;
    const all = inside?.all.filter(m => m.key === "rightnow") ?? [];
    mine = all[0];
    // The same name twice: which one counts is the reader's choice, so neither is ours to change.
    if (lists.length > 1 || all.length > 1) return kept("not_plain");
  }
  const own = there === undefined ? null : ours(there), place = a.toml && own ? tomlPlace(text, own) : null;
  if (there !== undefined) {
    if (own && server && same(own, server)) return { ...base, state: "already" };
    if (!own || (a.toml && !place)) return kept("own_entry", oldForm(there) ? { mode: narrowed(there) } : undefined);
  } else if (!server) return { ...base, state: "absent" };

  const nl = nlOf(text);
  let after: string, change: EntryPlan["change"];
  if (server && own) {
    change = "renew";
    after = a.toml ? text.slice(0, place!.from) + (text.startsWith(TOML_MARK, place!.from) ? TOML_MARK + nl : "") + tomlEntry(server, nl) + (text.slice(0, place!.to).endsWith(nl) ? nl : "") + text.slice(place!.to)
      : text.slice(0, mine!.value) + JSON.stringify(server, null, before(text, mine!.from) === null ? undefined : 2).split("\n").join(nl + (before(text, mine!.from) ?? "")) + text.slice(mine!.to);
  } else if (server) {
    change = "add";
    after = a.toml ? text + nl + whole(server, nl) : inside ? putIn(text, inside, "rightnow", server) : putIn(text, at!, a.list, { rightnow: server });
  } else {
    // A file that holds what setup writes into a new one, and nothing else, goes as a whole.
    if (text === whole(own!, nl)) return { ...base, state: "planned", change: "delete" };
    change = "take";
    after = a.toml ? tomlOut(text, place!) : takeOut(text, inside!, mine!);
  }
  const then = parsed(a, after), put = then && isObject(then[a.list]) ? (then[a.list] as Doc).rightnow : undefined;
  const right = then !== null && Bun.deepEquals(beside(a, then), beside(a, doc), true) && (server ? Bun.deepEquals(put, server, true) : put === undefined);
  return right ? { ...base, state: "planned", change, after } : kept("not_plain");
}

/** Whether the file is still, byte for byte and with the same rights, what the person was shown. */
const unchanged = (p: EntryPlan, platform: string): true | Why => {
  const now = look(p.path, platform);
  if (typeof now === "string") return now;
  return (now === null) === (p.seen === null) && (now === null || (now.bytes.equals(p.seen!.bytes) && now.mode === p.seen!.mode && now.uid === p.seen!.uid)) ? true : "changed";
};
class Left extends Error { constructor(readonly why: Why) { super(why); } }

/** What a setup left that was killed while it wrote: it may hold what the person's file holds. Only a name of ours whose program has ended. */
function sweep(dir: string, file: string): void {
  const head = `.${file}.rightnow-`;
  for (const name of readdirSync(dir)) {
    const pid = name.startsWith(head) ? Number(/^(\d{1,10})\.tmp$/.exec(name.slice(head.length))?.[1]) : 0;
    if (pid > 0 && (pid === process.pid || !alive(pid))) rmSync(join(dir, name), { force: true });
  }
}

/** Does what the plan says, or leaves the file as it is and says why. `held`: a test's own moment between the last look and the move. */
export function doEntry(p: EntryPlan, platform: string, held: () => void = () => {}): Why | null {
  if (p.state !== "planned") return null;
  const dir = dirname(p.path), tmp = join(dir, `.${basename(p.path)}.rightnow-${process.pid}.tmp`);
  const still = (): void => { const ok = unchanged(p, platform); if (ok !== true) throw new Left(ok); };
  let made = false;
  try {
    if (p.change === "delete") {
      held();
      still();
      rmSync(p.path);
      try { if (readdirSync(dir).length === 0) rmdirSync(dir); } catch { /* Another program took the folder or put something in. */ }
      return null;
    }
    if (p.seen === null) mkdirSync(dir, { recursive: true, mode: 0o700 });
    still();
    sweep(dir, basename(p.path));
    // A new name, opened only if nothing has it: a link that somebody laid there is never written through. Closed to others from its first byte.
    const fd = openSync(tmp, "wx", 0o600);
    made = true;
    try {
      writeFileSync(fd, p.after!);
      if (p.seen && platform !== "win32") {
        let mode = p.seen.mode;
        // The file's own group, or no right for a group at all.
        try { fchownSync(fd, p.seen.uid, p.seen.gid); } catch { mode &= ~0o070; }
        fchmodSync(fd, mode);
      }
      fsyncSync(fd);
    } finally { closeSync(fd); }
    held();
    // Looked at again right before each try of the move: whoever wrote in between keeps what they wrote.
    renameInto(tmp, p.path, p.after!, { read: () => null, rename: (from, to) => { still(); renameSync(from, to); } });
    return null;
  } catch (e) {
    if (e instanceof Left) return e.why;
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOSPC" || code === "EDQUOT" ? "disk_full" : code === "EACCES" || code === "EPERM" || code === "EBUSY" || code === "EROFS" ? "not_writable" : "not_written";
  } finally {
    if (made) try { rmSync(tmp, { force: true }); } catch { /* It is closed to others and named after us. */ }
  }
}

/** The agents whose settings start rightnow in the old way, by the name of the agent and the file, and the word for fewer tools. Only read. */
export function oldEntries(sys: Where): { agent: string; path: string; mode: string | null }[] {
  if (sys.platform !== "win32") return [];
  return AGENT_FILES.flatMap(a => {
    const path = agentPath(a, sys), seen = look(path, sys.platform, MOST_READ, false);
    const list = seen && typeof seen !== "string" ? parsed(a, seen.text)?.[a.list] : null;
    const old = isObject(list) ? Object.values(list).find(oldForm) : undefined;
    return old === undefined ? [] : [{ agent: a.name, path, mode: narrowed(old) }];
  });
}
