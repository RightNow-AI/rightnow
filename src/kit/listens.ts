import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { connect } from "node:net";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { networkInterfaces } from "node:os";
import { runChild } from "../core/child.ts";
import { rightsOf, STEP_MARK } from "./started.ts";
import type { StepJob } from "./step-job.ts";

/**
 * Where a kit's server really listens, as the kernel lists it (Linux: /proc). Its words name 127.0.0.1, and a name in them
 * can still mean another address on another machine, so what counts is what is open. Only TCP: a program that asks a name
 * server opens UDP sockets of its own for a moment.
 */
const LISTENING = "0A";

/** One address of /proc/net/tcp or tcp6: words of four bytes, each written backwards. */
export function addressOf(hex: string): { text: string; own: boolean } | null {
  if (!/^(?:[0-9A-F]{8}|[0-9A-F]{32})$/i.test(hex)) return null;
  const bytes = (hex.match(/.{8}/g) ?? []).flatMap(w => (w.match(/../g) ?? []).reverse().map(b => Number.parseInt(b, 16)));
  const v4 = (b: number[]) => ({ text: b.join("."), own: b[0] === 127 });
  if (bytes.length === 4) return v4(bytes);
  if (bytes.slice(0, 10).every(b => b === 0) && bytes[10] === 255 && bytes[11] === 255) return v4(bytes.slice(12));
  if (bytes.every(b => b === 0)) return { text: "[::]", own: false };
  if (bytes.slice(0, 15).every(b => b === 0) && bytes[15] === 1) return { text: "[::1]", own: true };
  return { text: `[${Array.from({ length: 8 }, (_, i) => ((bytes[2 * i]! << 8) | bytes[2 * i + 1]!).toString(16)).join(":")}]`, own: false };
}

/** The listening rows of one table that other machines can reach: of these sockets, of this user, or on this port whoever holds it. */
export function reachable(table: string, sockets: ReadonlySet<string>, port: number, user: number | null = null): string[] {
  const out: string[] = [];
  for (const line of table.split("\n").slice(1)) {
    const f = line.trim().split(/\s+/), [address, at] = (f[1] ?? "").split(":"), open = Number.parseInt(at ?? "", 16);
    if (f[3] !== LISTENING || address === undefined || !(open > 0) || !(sockets.has(f[9] ?? "") || open === port || (user !== null && f[7] === String(user)))) continue;
    const a = addressOf(address);
    if (a && !a.own) out.push(`${a.text}:${open}`);
  }
  return out;
}

/** The address that the kit's server is asked at. The same port at another address of this machine is another door. */
const HOST = "127.0.0.1";
/**
 * The listening rows of one table at this machine's own addresses, of these sockets or of this user, but for the server's own
 * door: a page that the person has open, and every program of this machine, reach each of them as they reach that one.
 */
export function doorsHere(table: string, sockets: ReadonlySet<string>, port: number, user: number | null = null): string[] {
  const out: string[] = [];
  for (const line of table.split("\n").slice(1)) {
    const f = line.trim().split(/\s+/), [address, at] = (f[1] ?? "").split(":"), open = Number.parseInt(at ?? "", 16);
    if (f[3] !== LISTENING || address === undefined || !(open > 0) || !(sockets.has(f[9] ?? "") || (user !== null && f[7] === String(user)))) continue;
    const a = addressOf(address);
    if (a?.own && !(a.text === HOST && open === port)) out.push(`${a.text}:${open}`);
  }
  return out;
}

const read = <T>(f: () => T, none: T): T => { try { return f(); } catch { return none; } };
const tables = (): string[] => ["tcp", "tcp6"].map(t => read(() => readFileSync(`/proc/self/net/${t}`, "latin1"), ""));

/** Every socket that listens now in this machine's own network, by its number: read before a server starts, what is not in it came up since. */
export function listening(): Set<string> {
  const out = new Set<string>();
  for (const t of tables()) for (const line of t.split("\n").slice(1)) { const f = line.trim().split(/\s+/); if (f[3] === LISTENING && f[9]) out.add(f[9]); }
  return out;
}

/**
 * What the server may have left (started.ts `strays`), and what listened before it started (`listening`): of those
 * programs, only the listens that came up since the start are the server's own.
 */
export interface Left { pids: readonly number[]; before: ReadonlySet<string> }

/**
 * The other doors of these programs at this machine's own addresses, as `doorsHere` says, and of what they left (`left`).
 * Empty where nothing is listed. Null where the system forbids to look into one of them: then nobody knows where else it listens.
 */
export function listensHere(pids: readonly number[], port: number, user: number | null = null, left?: Left): string[] | null {
  const sockets = socketsOf(pids, user, left);
  return sockets === null ? null : [...new Set(tables().flatMap(t => doorsHere(t, sockets, port, user)))];
}

/**
 * Every address at which these programs, or this port, can be reached from another machine. Empty where nothing is listed.
 * Null where the system forbids to look into one of them: then nobody knows, and that is never "nothing".
 * `user`: the programs run as a user of their own, and the table itself names the user of every socket.
 */
export function listensOutside(pids: readonly number[], port: number, user: number | null = null, left?: Left): string[] | null {
  const sockets = socketsOf(pids, user, left);
  return sockets === null ? null : [...new Set(tables().flatMap(t => reachable(t, sockets, port, user)))];
}

/**
 * The sockets that these programs hold, in this machine's own network, and those that what they left (`left`) opened since the
 * start. Null where the system forbids to look into one of these programs. With a user of its own, the table names them all.
 */
function socketsOf(pids: readonly number[], user: number | null, left?: Left): Set<string> | null {
  const sockets = new Set<string>();
  let forbidden = false;
  const net = (pid: number | "self") => read(() => readlinkSync(`/proc/${pid}/ns/net`), ""), here = net("self");
  // Only this machine's own network: what a server opens in a network of its own is reached from nowhere else. Null: nobody may look.
  const held = (pid: number): string[] | null => {
    if (net(pid) !== here && net(pid) !== "") return [];
    let fds: string[];
    try { fds = readdirSync(`/proc/${pid}/fd`); } catch (e) { return ["EACCES", "EPERM"].includes((e as { code?: string }).code ?? "") ? null : []; }
    return fds.flatMap(fd => /^socket:\[(\d+)\]$/.exec(read(() => readlinkSync(`/proc/${pid}/fd/${fd}`), ""))?.slice(1) ?? []);
  };
  for (const pid of user === null ? pids : []) {
    const some = held(pid);
    if (some === null) forbidden = true;
    else for (const at of some) sockets.add(at);
  }
  if (forbidden || user !== null || !left) return forbidden ? null : sockets;
  const hidden: (number[] | null)[] = [];
  for (const pid of left.pids) {
    const some = held(pid);
    if (some === null) hidden.push(rightsOf(pid));
    else for (const at of some) if (!left.before.has(at)) sockets.add(at);
  }
  // One that nobody may look into hides where it waits: every listen that came up since the start with its rights, and that no
  // program which may be looked into holds, is taken for its own, as at the kit's check.
  if (hidden.length > 0) {
    const placed = new Set(read(() => readdirSync("/proc"), [] as string[]).filter(n => /^\d+$/.test(n)).flatMap(n => held(Number(n)) ?? []));
    for (const t of tables()) for (const line of t.split("\n").slice(1)) {
      const f = line.trim().split(/\s+/), at = f[9] ?? "";
      if (f[3] === LISTENING && at && !left.before.has(at) && !placed.has(at) && hidden.some(r => r === null || r.includes(Number(f[7])))) sockets.add(at);
    }
  }
  return sockets;
}

/** The addresses that other machines know this one by. One of a single link carries that link's name with it. */
export const ownAddresses = (): string[] => Object.entries(networkInterfaces()).flatMap(([name, all]) => (all ?? []).filter(a => !a.internal)
  .map(a => (a.family === "IPv6" && a.scopeid ? `${a.address}%${process.platform === "win32" ? a.scopeid : name}` : a.address)));

/**
 * The same question where no /proc lists what is open (macOS, Windows): which of these addresses answer on this port. A
 * server that listens on 127.0.0.1 alone answers at none of them. It says nothing of another port, and only of this moment.
 */
export async function answersAt(port: number, addresses: readonly string[], waitMs = 500): Promise<string[]> {
  const asked = await Promise.all(addresses.map(host => new Promise<string | null>(done => {
    const s = connect({ host, port }), end = (is: string | null) => { clearTimeout(late); s.destroy(); done(is); }, late = setTimeout(() => end(null), waitMs);
    s.once("connect", () => end(host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`));
    s.on("error", () => end(null));
  })));
  return asked.filter(a => a !== null);
}

/**
 * One listening TCP socket of the system's own list, where no /proc lists them (macOS, Windows): who holds it, and where.
 * Windows names the program that made it instead, and says when it was made (`made`, in its own time of 100 ns steps).
 */
export interface Listen { pid: number; host: string; port: number; made?: bigint }
/** One program of the system's own list (macOS): its parent, its group, and whether it carries the server's own mark. */
export interface Program { pid: number; parent: number; group?: number; marked?: boolean }

/** An address that only this machine reaches. "*" and every other address are reached from other machines too. */
const near = (host: string): boolean => /^(?:127\.|::1$|::ffff:127\.)/i.test(host.replace(/^\[|\]$/g, "").replace(/%.*$/, ""));

/** "host:port" as lsof writes it: the port follows the last colon. */
function hostPort(text: string): { host: string; port: number } | null {
  const i = text.lastIndexOf(":"), port = Number(text.slice(i + 1));
  return i > 0 && Number.isInteger(port) && port > 0 && port < 65_536 ? { host: text.slice(0, i), port } : null;
}

/** lsof -F pn: a line "p<pid>" names the program of the lines after it, and a line "n<host>:<port>" is one of its listens. */
export function lsofListens(out: string): Listen[] {
  const all: Listen[] = [];
  let pid = 0;
  for (const line of out.split("\n").map(l => l.trim())) {
    if (line.startsWith("p")) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith("n") && pid > 0) { const at = hostPort(line.slice(1)); if (at) all.push({ pid, ...at }); }
  }
  return all;
}

/** MIB_TCPROW_OWNER_MODULE and MIB_TCP6ROW_OWNER_MODULE, as a 64-bit Windows lays them out: where the state, the port, the program and the time stand. */
const ROWS = { 2: { bytes: 160, state: 0, port: 8, pid: 20, made: 24 }, 23: { bytes: 192, state: 48, port: 20, pid: 52, made: 56 } } as const;
const LISTEN_STATE = 2;

/** An IPv6 address of 16 bytes as netstat writes it, in brackets: "::" and "::1" short, one of IPv4 with its dots. */
function v6Text(b: Uint8Array, scope: number): string {
  const groups = Array.from({ length: 8 }, (_, i) => ((b[2 * i]! << 8) | b[2 * i + 1]!).toString(16));
  const text = b.subarray(0, 10).every(x => x === 0) && b[10] === 255 && b[11] === 255 ? `::ffff:${[...b.subarray(12)].join(".")}`
    : groups.every(g => g === "0") ? "::" : groups.slice(0, 7).every(g => g === "0") && groups[7] === "1" ? "::1" : groups.join(":");
  return `[${text}${scope ? `%${scope}` : ""}]`;
}

/**
 * The listening rows of one table of GetExtendedTcpTable (TCP_TABLE_OWNER_MODULE_LISTENER): IPv4 (2) or IPv6 (23). Null
 * where it is not laid out as the system lays it: then nothing of it is read.
 */
export function tcpRows(table: Uint8Array, family: 2 | 23): Listen[] | null {
  const b = Buffer.from(table.buffer, table.byteOffset, table.byteLength), r = ROWS[family];
  if (b.length < 8) return null;
  const count = b.readUInt32LE(0), out: Listen[] = [];
  if (8 + count * r.bytes > b.length) return null;
  for (let i = 0; i < count; i++) {
    const at = 8 + i * r.bytes, port = (b[at + r.port]! << 8) | b[at + r.port + 1]!;
    if (b.readUInt32LE(at + r.state) !== LISTEN_STATE || !(port > 0)) return null;
    const host = family === 2 ? [...b.subarray(at + 4, at + 8)].join(".") : v6Text(b.subarray(at, at + 16), b.readUInt32LE(at + 16));
    out.push({ pid: b.readUInt32LE(at + r.pid), host, port, made: b.readBigUInt64LE(at + r.made) });
  }
  return out;
}

const loadWin = () => ({
  ip: dlopen("iphlpapi.dll", { GetExtendedTcpTable: { args: [FFIType.ptr, FFIType.ptr, FFIType.i32, FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.u32 } }).symbols,
  nt: dlopen("ntdll.dll", { NtQuerySystemInformation: { args: [FFIType.i32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 } }).symbols,
});
let win_: ReturnType<typeof loadWin> | null | undefined;
const winOf = (): ReturnType<typeof loadWin> | null => {
  if (win_ === undefined) try { win_ = process.platform === "win32" ? loadWin() : null; } catch { win_ = null; }
  return win_;
};
const TCP_LISTENERS = 6, TOO_SMALL = 122;

/** Every socket that listens for TCP on Windows now, with the program that made it and when. Null where the system does not say. */
export function tcpListens(): Listen[] | null {
  const w = winOf();
  if (!w) return null;
  const all: Listen[] = [];
  for (const family of [2, 23] as const) {
    let rows: Listen[] | null = null;
    try {
      for (let tries = 0, size = new Uint32Array(1), table: Buffer | null = null; tries < 8 && rows === null; tries++) {
        const said = w.ip.GetExtendedTcpTable(table ? ptr(table) : null, ptr(size), 0, family, TCP_LISTENERS, 0);
        if (said === TOO_SMALL) { table = Buffer.alloc(size[0]! + 4096); size[0] = table.length; continue; }
        if (said !== 0 || !table) return null;
        rows = tcpRows(table, family);
        if (rows === null) return null;
      }
    } catch { return null; }
    if (rows === null) return null;
    all.push(...rows);
  }
  return all;
}

/** SYSTEM_PROCESS_INFORMATION on a 64-bit Windows: the next entry's offset, then its start at 32 and its number at 80. */
const PROCESSES = 5, LENGTH_MISMATCH = -1073741820, START_AT = 32, PID_AT = 80;
/** The room that the list took the last time: it is read every few seconds. */
let roomOf = 1 << 20;

/**
 * When each program that runs now started, by its number, in the time of the system's own lists (Windows): all of them,
 * also those that this CLI may not open. Null where the system does not say.
 */
export function startTimes(): Map<number, bigint> | null {
  const w = winOf();
  if (!w) return null;
  try {
    for (let room = roomOf; room <= 1 << 28; room *= 2) {
      const list = Buffer.alloc(room), said = w.nt.NtQuerySystemInformation(PROCESSES, ptr(list), room, null);
      if (said === LENGTH_MISMATCH) continue;
      if (said !== 0) return null;
      roomOf = room;
      const out = new Map<number, bigint>();
      for (let at = 0; ;) {
        out.set(Number(list.readBigUInt64LE(at + PID_AT)), list.readBigUInt64LE(at + START_AT));
        const next = list.readUInt32LE(at);
        if (next === 0) break;
        at += next;
      }
      return out;
    }
  } catch { /* not read */ }
  return null;
}

/** One socket as the table names it: the very same one, and not another that came at its number or its port since. */
const rowOf = (l: Listen): string => `${l.pid} ${l.host} ${l.port} ${l.made ?? ""}`;

/**
 * The listens of one server where the system names only the program that made each socket, and keeps that number when the
 * maker has ended and a program that took the socket over holds it (Windows). A number proves nothing by itself: a listen
 * is another program's only where the system's own times show it, because the socket was made before the server's first
 * program started (`since`), or because the program that has its number now runs outside the server and started no later
 * than the socket was made, so that it made it (`started`: when each program that runs now started). Every listen that a
 * program of the server's job made is the server's, whatever time it says.
 * Each list is read at a moment of its own, so a program that ended between them shows nothing. A listen that no list
 * explains is the server's only where it still stands when the others were read (`still`: the table read once more after
 * them): then a program holds it that nobody can name. One that is gone by then was its maker's alone, and is reached by nobody.
 */
export const serversOf = (listens: readonly Listen[], ours: ReadonlySet<number>, since: bigint, started: ReadonlyMap<number, bigint>, still: readonly Listen[]): Listen[] => {
  const stands = new Set(still.map(rowOf));
  return listens.filter(l => {
    if (ours.has(l.pid)) return true;
    const now = started.get(l.pid);
    if (l.made && (l.made < since || (now !== undefined && now <= l.made))) return false;
    return stands.has(rowOf(l));
  });
};

/**
 * The listens of one server now, on Windows: the table first, as each socket in it was made before the look, so that where
 * a program of the server made it and still runs, the job holds that one then; then the job's look, the start times, and
 * the table once more. Null where any of them is missing, where the look is not sure, or where its first program has no time.
 */
export async function ownListens(root: number, mine: Mine): Promise<Listen[] | null> {
  const listens = tcpListens(), ours = listens && await programsAway(root, mine), started = ours?.sure ? startTimes() : null, since = started?.get(root), still = since === undefined ? null : tcpListens();
  return listens && ours?.sure && started && since !== undefined && still ? serversOf(listens, ours.all, since, started, still) : null;
}

/**
 * ps -A -E -ww -o pid= -o ppid= -o pgid= -o command= (macOS): three numbers, then the program's words and the environment
 * it was started with. `mark`: the words `RIGHTNOW_STEP_ID=<mark>` stand there, as in every program of this one start.
 */
export function psPrograms(out: string, mark: string | null = null): Program[] {
  const own = mark === null ? null : ` ${STEP_MARK}=${mark} `;
  return out.split("\n").flatMap(line => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)(?:\s(.*))?$/.exec(line.replace(/\r$/, ""));
    if (!m) return [];
    const [pid, parent, group] = [m[1], m[2], m[3]].map(Number) as [number, number, number];
    return Number.isSafeInteger(pid) && Number.isSafeInteger(parent) && Number.isSafeInteger(group) ? [{ pid, parent, group, ...(own !== null && { marked: ` ${m[4] ?? ""} `.includes(own) }) }] : [];
  });
}

/**
 * The programs of one server: the one that was started, every program that one started, those that stayed in its group,
 * and every one that carries its mark, with all they started. A number at the top that the system gave to another
 * program since (it runs without the mark) is not followed: then only the mark says which are its own.
 */
export function treeOf(root: number, programs: readonly Program[]): Set<number> {
  const top = programs.find(p => p.pid === root), reused = top?.marked === false;
  const tree = new Set(programs.filter(p => p.marked).map(p => p.pid));
  if (!reused) tree.add(root);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of programs) {
      if (p.pid <= 0 || tree.has(p.pid)) continue;
      if (tree.has(p.parent) || (!reused && p.group === root)) { tree.add(p.pid); grew = true; }
    }
  }
  return tree;
}

/** Of these listens, those of these programs that other machines reach, as host:port. */
export const awayOf = (listens: readonly Listen[], tree: ReadonlySet<number>): string[] =>
  [...new Set(listens.filter(l => tree.has(l.pid) && !near(l.host)).map(l => `${l.host}:${l.port}`))];

/** How the programs of one server are known where no /proc lists them: on Windows by its job, elsewhere by its mark. */
export interface Mine { job?: StepJob | null; mark?: string | null }
const PS = ["/bin/ps", "-A", "-E", "-ww", "-o", "pid=", "-o", "ppid=", "-o", "pgid=", "-o", "command="];

/**
 * The programs of one server now, where no /proc lists them: those of its job and those that one of them started outside it
 * (Windows), or its tree, its group and all that carry its mark (macOS). `sure`: its own program is among them as such, so
 * the system's list showed what it has to show, and none of them is outside its job.
 * Null where no list was read.
 */
export async function programsAway(root: number, mine: Mine): Promise<{ all: Set<number>; sure: boolean } | null> {
  if (process.platform === "win32") {
    // What one of its programs started outside its job is its own as well, and then nobody can say what that one started.
    const now = mine.job?.look() ?? null;
    return now === null ? null : { all: new Set([...now.held, ...now.away]), sure: now.held.includes(root) && now.away.length === 0 };
  }
  if (!mine.mark) return null;
  const listing = await runChild(PS, { timeoutMs: 10_000 });
  if (listing.code !== 0) return null;
  const programs = psPrograms(listing.out, mine.mark).filter(p => p.pid !== process.pid), all = treeOf(root, programs);
  return { all, sure: programs.some(p => p.pid === root && p.marked) };
}

/**
 * Where the programs of one server listen for other machines, where no /proc lists it: the system's own lists (macOS: lsof
 * and ps; Windows: its listens with who made each and when, the server's job, when each program started, and its listens
 * once more: ownListens). Null where a list cannot be read, where the program at the top is not in it as the server's own,
 * or where nothing of its own listens on `port` although the server answers there (`answers`): a list that does not see
 * what answers is no look.
 */
export async function listensAway(root: number, port: number, answers: boolean, mine: Mine): Promise<string[] | null> {
  let own: Listen[];
  if (process.platform === "win32") {
    const listed = await ownListens(root, mine);
    if (listed === null) return null;
    own = listed;
  } else {
    const [listed, ours] = await Promise.all([runChild(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"], { timeoutMs: 10_000 }), programsAway(root, mine)]);
    // lsof says 1 where nothing listens at all: what it printed decides.
    if (listed.code === null || ours === null || !ours.sure) return null;
    own = lsofListens(listed.out).filter(l => ours.all.has(l.pid));
  }
  if (answers && !own.some(l => l.port === port)) return null;
  return awayOf(own, new Set(own.map(l => l.pid)));
}

/**
 * Ends the programs of one server where no /proc lists them, as StepProcesses does on Linux: once its own program has ended,
 * each gets `gentleMs` to end by itself, then a termination, then a kill. Windows ends its job at once, and what a program
 * of it started outside it. Answers the numbers that still run after that. Its own number is never signalled here: the
 * system may have given it to another program.
 */
export async function endAway(root: number, mine: Mine, gentleMs: number, termMs: number): Promise<number[]> {
  const left = async (): Promise<number[]> => [...(await programsAway(root, mine))?.all ?? []].filter(pid => pid !== root && pid !== process.pid);
  const gone = async (ms: number, again?: (pids: number[]) => void): Promise<number[]> => {
    for (const until = performance.now() + ms; ; await Bun.sleep(100)) {
      const now = await left();
      if (now.length === 0 || performance.now() > until) return now;
      again?.(now);
    }
  };
  const send = (pids: readonly number[], signal: NodeJS.Signals): void => { if (mine.job) { mine.job.end(); return; } for (const pid of pids) try { process.kill(pid, signal); } catch { /* gone */ } };
  let now = await gone(gentleMs);
  if (now.length === 0) return now;
  send(now, "SIGTERM");
  now = await gone(termMs);
  if (now.length === 0) return now;
  return gone(10_000, pids => send(pids, "SIGKILL"));
}
