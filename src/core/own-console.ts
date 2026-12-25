import { dlopen, FFIType, ptr } from "bun:ffi";
import { isatty } from "node:tty";

/**
 * Closes a console window that Windows opened for this program alone. A coding agent's app without a console starts `rightnow`, reads what it
 * says through pipes, and an older Windows than 11 24H2 shows a black window with our name meanwhile (on a newer one the program's manifest
 * keeps it away: scripts/no-window.ts). Nothing is closed where a person has a terminal: there the input, the output or the errors are that
 * terminal, or another program shares the console.
 */
export function closeOwnConsole(): boolean {
  if (process.platform !== "win32" || isatty(0) || isatty(1) || isatty(2)) return false;
  try {
    const kernel = dlopen("kernel32.dll", { GetConsoleProcessList: { args: [FFIType.ptr, FFIType.u32], returns: FFIType.u32 }, FreeConsole: { args: [], returns: FFIType.i32 } }).symbols;
    return kernel.GetConsoleProcessList(ptr(new Uint32Array(2)), 2) === 1 && kernel.FreeConsole() !== 0;
  } catch { return false; }
}
