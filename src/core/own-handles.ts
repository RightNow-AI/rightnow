import { dlopen, FFIType, ptr } from "bun:ffi";

const load = () => dlopen("kernel32.dll", {
  GetCurrentProcess: { args: [], returns: FFIType.i64 },
  GetProcessHandleCount: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
  GetHandleInformation: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
  SetHandleInformation: { args: [FFIType.i64, FFIType.u32, FFIType.u32], returns: FFIType.i32 },
}).symbols;
let kernel: ReturnType<typeof load> | undefined;
const INHERIT = 1;

/**
 * Keeps what this program was handed from the next program it starts, on Windows. PowerShell hands on every open handle that
 * may be handed on, so an agent's own pipe comes here beside our three, and from here it went to a program that outlives this
 * one: whoever read to the end of that pipe waited for that program, ten minutes for a sign-in page. A child's own input and
 * output are not touched: they are made for it when it starts. How many lost the mark is the answer, and 0 where nothing could be read.
 */
export function keepHandles(): number {
  if (process.platform !== "win32") return 0;
  try {
    kernel ??= load();
    const n = new Uint32Array(1);
    if (kernel.GetProcessHandleCount(kernel.GetCurrentProcess(), ptr(n)) === 0) return 0;
    let left = n[0]!, kept = 0;
    // A handle is a multiple of 4, and Windows gives the lowest free one, so the open ones stand close together.
    for (let handle = 4; left > 0 && handle < 1 << 20; handle += 4) {
      if (kernel.GetHandleInformation(handle, ptr(n)) === 0) continue;
      left--;
      if ((n[0]! & INHERIT) !== 0 && kernel.SetHandleInformation(handle, INHERIT, 0) !== 0) kept++;
    }
    return kept;
  } catch { return 0; }
}
