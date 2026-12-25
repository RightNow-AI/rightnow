import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { rightsOf } from "./started.ts";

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
