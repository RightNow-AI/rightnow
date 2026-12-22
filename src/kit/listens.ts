import { readdirSync, readFileSync, readlinkSync } from "node:fs";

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

/**
 * Every address at which these programs, or this port, can be reached from another machine. Empty where nothing is listed.
 * Null where the system forbids to look into one of them: then nobody knows, and that is never "nothing".
 * `user`: the programs run as a user of their own, and the table itself names the user of every socket.
 */
export function listensOutside(pids: readonly number[], port: number, user: number | null = null): string[] | null {
  const read = <T>(f: () => T, none: T): T => { try { return f(); } catch { return none; } };
  const sockets = new Set<string>();
  let forbidden = false;
  const held = (pid: number): string[] => { try { return readdirSync(`/proc/${pid}/fd`); } catch (e) { forbidden ||= ["EACCES", "EPERM"].includes((e as { code?: string }).code ?? ""); return []; } };
  const net = (pid: number | "self") => read(() => readlinkSync(`/proc/${pid}/ns/net`), ""), here = net("self");
  // Only this machine's own network: what a server opens in a network of its own is reached from nowhere else.
  for (const pid of user === null ? pids : []) {
    if (net(pid) !== here && net(pid) !== "") continue;
    for (const fd of held(pid)) {
      const at = /^socket:\[(\d+)\]$/.exec(read(() => readlinkSync(`/proc/${pid}/fd/${fd}`), ""));
      if (at) sockets.add(at[1]!);
    }
  }
  return forbidden ? null : [...new Set(["tcp", "tcp6"].flatMap(t => reachable(read(() => readFileSync(`/proc/self/net/${t}`, "latin1"), ""), sockets, port, user)))];
}
