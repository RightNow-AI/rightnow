import { dlopen, FFIType, ptr, read, toArrayBuffer, type Pointer } from "bun:ffi";

/**
 * Reads of Windows' own records, made in this process through the system's own libraries: who owns a folder (a child
 * program before, Windows PowerShell's Get-Acl, about a second a save), what an account is called, and when a process
 * started. Nothing is changed. Every failure (another system, a library that does not load, a path or a process this user
 * may not read) answers null, and the caller does what it did without the answer.
 */

type Libs = ReturnType<typeof load>;
let libs: Libs | null | undefined;

function load() {
  const advapi = dlopen("advapi32.dll", {
    GetNamedSecurityInfoW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.u32 },
    ConvertSidToStringSidW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
    ConvertStringSidToSidW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
    LookupAccountSidW: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  });
  const kernel = dlopen("kernel32.dll", {
    LocalFree: { args: [FFIType.ptr], returns: FFIType.ptr },
    OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.ptr },
    GetProcessTimes: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
    CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
  });
  return { advapi: advapi.symbols, kernel: kernel.symbols };
}

function sys(): Libs | null {
  if (process.platform !== "win32") return null;
  if (libs === undefined) {
    try {
      libs = load();
    } catch {
      libs = null;
    }
  }
  return libs;
}

/** A string as Windows' wide calls take it: UTF-16, ending in a zero. */
function wide(s: string): Buffer {
  const b = Buffer.alloc((s.length + 1) * 2);
  b.write(s, "utf16le");
  return b;
}

/** The zero-ended UTF-16 string at `at`, at most 256 characters (a SID string is far shorter). */
function wideAt(at: Pointer): string | null {
  let n = 0;
  while (n < 256 && read.u16(at, n * 2) !== 0) n++;
  return n === 256 ? null : Buffer.from(toArrayBuffer(at, 0, n * 2)).toString("utf16le");
}

const SE_FILE_OBJECT = 1;
const OWNER_SECURITY_INFORMATION = 1;

/** Who owns the file or folder at `path`, as a SID string (S-1-...), or null when it cannot be read. */
export function ownerSid(path: string): string | null {
  const l = sys();
  if (l === null) return null;
  try {
    const sid = new BigUint64Array(1);
    const sd = new BigUint64Array(1);
    const name = wide(path);
    if (l.advapi.GetNamedSecurityInfoW(ptr(name), SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, ptr(sid), null, null, null, ptr(sd)) !== 0) return null;
    try {
      if (sid[0] === 0n) return null;
      const text = new BigUint64Array(1);
      if (!l.advapi.ConvertSidToStringSidW(Number(sid[0]) as Pointer, ptr(text)) || text[0] === 0n) return null;
      try {
        const s = wideAt(Number(text[0]) as Pointer);
        return s !== null && /^S-1-[0-9]+(?:-[0-9]+)+$/.test(s) ? s : null;
      } finally {
        l.kernel.LocalFree(Number(text[0]) as Pointer);
      }
    } finally {
      if (sd[0] !== 0n) l.kernel.LocalFree(Number(sd[0]) as Pointer);
    }
  } catch {
    return null;
  }
}

/**
 * What Windows calls the account or group `sid` names (a SID string, or SDDL's two letters for one), as the system gives
 * it: text from this machine. The computer's or domain's name that comes with it is dropped. null when it has no name
 * here (an account that is gone) or cannot be read.
 */
export function accountName(sid: string): string | null {
  const l = sys();
  if (l === null || !/^(?:[A-Z]{2}|S-1-[0-9]+(?:-[0-9]+)+)$/.test(sid)) return null;
  try {
    const at = new BigUint64Array(1);
    const given = wide(sid);
    if (!l.advapi.ConvertStringSidToSidW(ptr(given), ptr(at)) || at[0] === 0n) return null;
    try {
      const name = new Uint16Array(256);
      const domain = new Uint16Array(256);
      // The two buffers' lengths, then the kind of account, which is not read.
      const sizes = new Uint32Array([name.length, domain.length, 0]);
      if (!l.advapi.LookupAccountSidW(null, Number(at[0]) as Pointer, ptr(name), ptr(sizes, 0), ptr(domain), ptr(sizes, 4), ptr(sizes, 8))) return null;
      const n = name.indexOf(0);
      return n > 0 ? Buffer.from(name.buffer, 0, n * 2).toString("utf16le") : null;
    } finally {
      l.kernel.LocalFree(Number(at[0]) as Pointer);
    }
  } catch {
    return null;
  }
}

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

/**
 * When the process `pid` started, as Windows counts it (100 ns steps since 1601), or null when it cannot be read: no
 * such process, or one this user may not ask about. A pid Windows gave to a new process answers another time.
 */
export function processStarted(pid: number): string | null {
  const l = sys();
  if (l === null || !Number.isInteger(pid) || pid <= 0) return null;
  try {
    const h = l.kernel.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if (!h) return null;
    try {
      const t = new BigUint64Array(4);
      if (!l.kernel.GetProcessTimes(h, ptr(t, 0), ptr(t, 8), ptr(t, 16), ptr(t, 24)) || t[0] === 0n) return null;
      return t[0]!.toString();
    } finally {
      l.kernel.CloseHandle(h);
    }
  } catch {
    return null;
  }
}

/** Windows' count (100 ns since 1601) at the Unix epoch. */
const EPOCH_1601 = 116_444_736_000_000_000n;

/** When the process `pid` started, in milliseconds since the Unix epoch, or null as processStarted. */
export function processStartedMs(pid: number): number | null {
  const t = processStarted(pid);
  if (t === null) return null;
  const ms = Number((BigInt(t) - EPOCH_1601) / 10_000n);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
