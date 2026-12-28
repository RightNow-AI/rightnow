import { dlopen, FFIType, ptr } from "bun:ffi";
import { isatty } from "node:tty";

const load = () => dlopen("kernel32.dll", {
  GetConsoleProcessList: { args: [FFIType.ptr, FFIType.u32], returns: FFIType.u32 },
  FreeConsole: { args: [], returns: FFIType.i32 },
  CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.i64 },
  Process32FirstW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
  Process32NextW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
}).symbols;

/**
 * Closes a console window that Windows opened for this program alone. A coding agent's app without a console starts `rightnow`, reads what it
 * says through pipes, and an older Windows than 11 24H2 shows a black window with our name meanwhile (on a newer one the program's manifest
 * keeps it away: scripts/no-window.ts). Nothing is closed where a person has a terminal: there the input, the output or the errors are that
 * terminal, or another program shares the console. A built program does it before anything else of it is read (first-act.ts).
 */
export function closeOwnConsole(): boolean {
  if (process.platform !== "win32" || isatty(0) || isatty(1) || isatty(2)) return false;
  try {
    const kernel = load();
    return kernel.GetConsoleProcessList(ptr(new Uint32Array(2)), 2) === 1 && kernel.FreeConsole() !== 0;
  } catch { return false; }
}

/** The programs that run now, by number: who started each one, and its file's name in small letters. */
export type Programs = ReadonlyMap<number, { parent: number; name: string }>;
/** Read on Windows alone, in this process. Empty where it cannot be read. Nothing of it is kept, shown or sent. */
export function programs(): Programs {
  const all = new Map<number, { parent: number; name: string }>();
  if (process.platform !== "win32") return all;
  try {
    // PROCESSENTRY32W on a 64-bit Windows: 568 bytes, the number at 8, who started it at 32 and the name from 44.
    const kernel = load(), entry = Buffer.alloc(568), snapshot = kernel.CreateToolhelp32Snapshot(2, 0);
    if (snapshot === -1n) return all;
    entry.writeUInt32LE(568, 0);
    for (let more = kernel.Process32FirstW(snapshot, ptr(entry)); more !== 0; more = kernel.Process32NextW(snapshot, ptr(entry))) {
      const name = entry.toString("utf16le", 44, 564);
      all.set(entry.readUInt32LE(8), { parent: entry.readUInt32LE(32), name: name.slice(0, name.indexOf("\0")).toLowerCase() });
    }
    kernel.CloseHandle(snapshot);
  } catch { all.clear(); }
  return all;
}

/** The programs of this console, by number. Empty where there is none and where they are more than anybody's window holds. */
function sharers(): number[] {
  try {
    const list = new Uint32Array(64), n = load().GetConsoleProcessList(ptr(list), list.length);
    return n > list.length ? [] : [...list.subarray(0, n)];
  } catch { return []; }
}

/** What the old tools entry of Windows (`cmd /d /c rightnow mcp`) puts above this program: cmd, or cmd and npm's starter, which node runs. */
function above(all: Programs, self: number): { cmd: number; starter: number | null } | null {
  const up = (pid: number) => { const at = all.get(pid)?.parent; return at === undefined ? undefined : { pid: at, name: all.get(at)?.name }; };
  const first = up(self), second = first?.name === "node.exe" ? up(first.pid) : undefined;
  return first?.name === "cmd.exe" ? { cmd: first.pid, starter: null } : second?.name === "cmd.exe" ? { cmd: second.pid, starter: first!.pid } : null;
}
export interface Seat { platform: string; self: number; tty: (fd: number) => boolean; programs: () => Programs; sharers: () => number[] }
const HERE: Seat = { platform: process.platform, self: process.pid, tty: isatty, programs, sharers };

/**
 * Whether the tool server that reads a program's pipe was started through cmd and npm's starter, as the old entry does it. Cmd right above
 * this program does not count: an app that starts every entry through cmd does so with today's too.
 */
export const throughCmd = (s: Seat = HERE): boolean => s.platform === "win32" && !s.tty(0) && above(s.programs(), s.self)?.starter != null;

/**
 * Whether the tool server sits in a window that nobody asked for and hears nobody. A program that starts an entry through cmd without any
 * console (Node's `detached`) gives its pipes to cmd. cmd lets what it starts inherit them and does not name them for it (no
 * STARTF_USESTDHANDLES), and it has no console to share, so Windows opens a new one for that program, and its input and output are the new
 * window instead of the pipes: the agent waits for an answer that never comes, and the window stays. Windows has no documented call that
 * gives the pipes back. Known by what stands in the window: this program and those that led to it, the first of them node (npm's starter,
 * or npx with a cmd of its own between) or this program itself, under a cmd that is not in it. A person's own terminal has its shell as the first.
 */
export function deafWindow(s: Seat = HERE): boolean {
  if (s.platform !== "win32" || !s.tty(0) || !s.tty(1)) return false;
  const others = new Set(s.sharers());
  if (!others.delete(s.self)) return false;
  const all = s.programs();
  let first = s.self;
  for (let up = all.get(first)?.parent; up !== undefined && others.delete(up); up = all.get(first)?.parent) first = up;
  return others.size === 0 && (first === s.self || all.get(first)?.name === "node.exe") && above(all, first) !== null;
}
