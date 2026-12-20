import { shellQuote } from "../src/core/output.ts";

/** Absolute test folders passed as arguments to this shell. Linux engine commands stay POSIX. */
export function pathWord(path: string): string {
  if (process.platform !== "win32" || process.env.MSYSTEM) return shellQuote(path);
  // A checkout under a share or a parent such as $build uses PowerShell's literal form.
  if (/\\\\|[$`%!\u201C\u201D\u201E]/.test(path)) return `'${path.replace(/['\u2018\u2019\u201A\u201B]/g, "$&$&")}'`;
  return `"${path}"`;
}
