import { CString, dlopen, FFIType, type Pointer } from "bun:ffi";

/**
 * The word that the driver of a Mac's own chip has for it, as its maker's compiler is told it. It is asked in this process
 * through the libraries that every Mac has: no program is started, none of the developer tools is looked for, and nothing is
 * sent. No name of a chip stands here, and nothing is guessed from one.
 */
const WORD = /^[a-z][a-z0-9_.-]{0,23}$/;
/** What a Mac says whose chip is not its own: the language that its driver takes, and no chip. */
const LANGUAGE = /^air/;

/** What a report holds of that word. Nothing, where the driver said none or something that is no such word. */
export const chipSaid = (word: string | null): { chip_word?: string; virtual?: true } => word === null || !WORD.test(word) ? {} : LANGUAGE.test(word) ? { virtual: true } : { chip_word: word };

const { ptr: P, bool } = FFIType, FRAMEWORKS = "/System/Library/Frameworks", OBJC = "/usr/lib/libobjc.A.dylib";
let asked: string | null | undefined;
/** Null where this is no Mac, its system is older than the word (macOS 14), or a library does not answer. A chip stays the same, so one answer serves this whole program. */
export const chipWord = (): string | null => asked === undefined ? asked = process.platform === "darwin" ? ask() : null : asked;
function ask(): string | null {
  try {
    // Without this one beside it, the driver of a chip is not found from a program that has no window.
    dlopen(`${FRAMEWORKS}/CoreGraphics.framework/CoreGraphics`, { CGMainDisplayID: { args: [], returns: FFIType.u32 } });
    const metal = dlopen(`${FRAMEWORKS}/Metal.framework/Metal`, { MTLCreateSystemDefaultDevice: { args: [], returns: P } }).symbols;
    const objc = dlopen(OBJC, { sel_registerName: { args: [P], returns: P }, objc_msgSend: { args: [P, P], returns: P }, objc_autoreleasePoolPush: { args: [], returns: P }, objc_autoreleasePoolPop: { args: [P], returns: FFIType.void } }).symbols;
    // The same call with one more thing said to it.
    const asks = dlopen(OBJC, { objc_msgSend: { args: [P, P, P], returns: bool } }).symbols;
    const named = (name: string): Pointer => objc.sel_registerName(Buffer.from(`${name}\0`)) as Pointer, pool = objc.objc_autoreleasePoolPush();
    try {
      let at = metal.MTLCreateSystemDefaultDevice() as Pointer | null;
      // Each of them is asked whether it knows the question first: one that does not would end this program.
      for (const name of ["architecture", "name", "UTF8String"]) {
        if (!at || !asks.objc_msgSend(at, named("respondsToSelector:"), named(name))) return null;
        at = objc.objc_msgSend(at, named(name)) as Pointer | null;
      }
      return at ? new CString(at).toString() : null;
    } finally { objc.objc_autoreleasePoolPop(pool); }
  } catch { return null; }
}
