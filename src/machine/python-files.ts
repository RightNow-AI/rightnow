import { closeSync, existsSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/**
 * What a Python here is, read from its files alone. Nothing of it is started: which Python the person's own programs run
 * with is theirs to start, and it can lie in the very project that somebody opened. Where the files do not say something
 * for sure, the answer is null, never a guess.
 */
export interface PythonFiles {
  version: string | null;
  /** The version of a package, by what its installer wrote. */
  package(name: string): string | null;
  /** Whether its packages hold this file, by its path in them. */
  holds(file: string): boolean;
}

const MOST = 65_536;
function text(path: string): string {
  try {
    if (!statSync(path).isFile()) return "";
    const fd = openSync(path, "r");
    try { const b = Buffer.alloc(MOST); return b.toString("utf8", 0, readSync(fd, b, 0, MOST, 0)); } finally { closeSync(fd); }
  } catch { return ""; }
}
const names = (folder: string): string[] => { try { return readdirSync(folder); } catch { return []; } };
const plain = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, "-");
const VERSION = /^3\.[0-9]{1,3}\.[0-9]{1,4}(?:(?:a|b|rc)[0-9]{1,3})?$/, PACKAGE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;

export function pythonFiles(python: string, windows = process.platform === "win32", home = homedir()): PythonFiles {
  const beside = dirname(python), up = dirname(beside);
  // An environment says in one file which Python it was made from.
  const of = [up, beside].find(at => existsSync(join(at, "pyvenv.cfg"))), said = of === undefined ? "" : text(join(of, "pyvenv.cfg"));
  const word = (key: string): string | undefined => new RegExp(`^${key}[ \\t]*=[ \\t]*(3\\.[0-9]+\\.[0-9]+(?:(?:a|b|rc)[0-9]+)?)`, "m").exec(said)?.[1];
  let real = python;
  try { real = realpathSync(python); } catch { /* read by its own path */ }
  const root = windows ? dirname(real) : dirname(dirname(real)), libs = (at: string): string[] => names(join(at, "lib")).filter(n => /^python3\.[0-9]{1,3}t?$/.test(n));
  const own = /^python3\.[0-9]{1,3}t?$/.exec(real.split(/[\\/]/).at(-1)!)?.[0] ?? (libs(root).length === 1 ? libs(root)[0]! : null);
  const header = windows ? join(root, "include", "patchlevel.h") : own === null ? null : join(root, "include", own, "patchlevel.h");
  const found = of !== undefined ? word("version_info") ?? word("version") : header === null ? undefined : /^#define[ \t]+PY_VERSION[ \t]+"([^"\r\n]+?)\+?"/m.exec(text(header))?.[1];
  const version = found !== undefined && VERSION.test(found) ? found : null;

  const packagesOf = (at: string, lib: string | null): string[] => windows ? [join(at, "Lib", "site-packages")]
    : (lib !== null ? [lib] : libs(at).length === 1 ? libs(at) : []).flatMap(l => ["lib", "lib64"].flatMap(b => ["site-packages", "dist-packages"].map(p => join(at, b, l, p))));
  const ofRoot = (): string[] => [...packagesOf(root, own), ...(windows || own === null ? [] : [join(home, ".local", "lib", own, "site-packages")])];
  const lib = version === null ? null : `python${version.split(".").slice(0, 2).join(".")}`;
  const folders = of === undefined ? ofRoot() : [...packagesOf(of, lib !== null && existsSync(join(of, "lib", lib)) ? lib : null), ...(/^include-system-site-packages[ \t]*=[ \t]*true/im.test(said) ? ofRoot() : [])];
  return {
    version,
    package(name) {
      for (const folder of folders) {
        const papers = names(folder).filter(n => { const m = /^(.+?)-[^-]+\.dist-info$/.exec(n); return m !== null && plain(m[1]!) === plain(name); });
        // Two of them are what an update left half done: nobody knows which one is loaded.
        if (papers.length > 1) return null;
        const v = papers.length === 1 ? /^Version:[ \t]*(\S+)[ \t]*$/m.exec(text(join(folder, papers[0]!, "METADATA")).split(/\r?\n\r?\n/)[0]!)?.[1] : undefined;
        if (papers.length === 1) return v !== undefined && PACKAGE.test(v) ? v : null;
      }
      return null;
    },
    holds: file => folders.some(folder => existsSync(join(folder, ...file.split("/")))),
  };
}
