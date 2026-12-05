/**
 * Moves the CLI to a new version, everywhere the version is written, then rebuilds the catalog:
 *
 *   bun run scripts/bump.ts <x.y.z>
 *
 * - src/core/version.ts: VERSION, the one source every command, package and page reads.
 * - package.json: "version".
 * - scripts/install.sh and scripts/install.ps1: MIN_RELEASE (the installers' floor is the version they ship with,
 *   publish.ts refuses otherwise) and every example that names the current version.
 * - docs/commands.json and docs/commands.md, by running scripts/catalog.ts.
 *
 * A version only moves up. The same version again changes nothing, so a bump can be rerun. The website copies of the
 * installers and the catalog follow at release time, not here.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../src/core/version.ts";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** -1, 0 or 1 as a is below, equal to or above b (both x.y.z). */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a)!.slice(1).map(Number);
  const pb = SEMVER.exec(b)!.slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! < pb[i]! ? -1 : 1;
  return 0;
}

/** The files a bump writes, by path from the repository root. */
export const BUMPED = ["src/core/version.ts", "package.json", "scripts/install.sh", "scripts/install.ps1"] as const;

const escape = (v: string) => v.replaceAll(".", "\\.");
/** The version as a whole word: not part of a longer number (10.1.3, 0.1.30) and not inside a dotted name. */
const word = (v: string) => new RegExp(`(?<![\\d.])${escape(v)}(?![\\d.]*\\d)`, "g");

/** Each file's new text. Throws when a file does not hold the version where it must, so nothing half-bumped is written. */
export function bumpTexts(texts: Record<(typeof BUMPED)[number], string>, from: string, to: string): Record<(typeof BUMPED)[number], string> {
  if (!SEMVER.test(to)) throw new Error(`'${to}' is not a version like 2.0.0`);
  if (!SEMVER.test(from)) throw new Error(`the current version '${from}' is not like 2.0.0`);
  if (compareVersions(to, from) < 0) throw new Error(`${to} is below the current ${from}: a version only moves up`);
  const one = (name: string, text: string, re: RegExp, line: string): string => {
    const n = [...text.matchAll(new RegExp(re.source, "gm"))].length;
    if (n !== 1) throw new Error(`${name} holds ${n} lines like ${re.source}, not one`);
    return text.replace(new RegExp(re.source, "m"), line);
  };
  const version = one("src/core/version.ts", texts["src/core/version.ts"], /^export const VERSION = "[^"]*";$/, `export const VERSION = "${to}";`);
  const pkg = one("package.json", texts["package.json"], /^  "version": "[^"]*",$/, `  "version": "${to}",`);
  const sh = one("scripts/install.sh", texts["scripts/install.sh"], /^MIN_RELEASE="[^"]*"$/, `MIN_RELEASE="${to}"`).replace(word(from), to);
  const ps1 = one("scripts/install.ps1", texts["scripts/install.ps1"], /^(\s*)\$MIN_RELEASE = '[^']*'$/, `$1$MIN_RELEASE = '${to}'`).replace(word(from), to);
  return { "src/core/version.ts": version, "package.json": pkg, "scripts/install.sh": sh, "scripts/install.ps1": ps1 };
}

if (import.meta.main) {
  const to = process.argv[2] ?? "";
  const root = join(import.meta.dir, "..");
  const read = Object.fromEntries(BUMPED.map((f) => [f, readFileSync(join(root, f), "utf8")])) as Record<(typeof BUMPED)[number], string>;
  const next = bumpTexts(read, VERSION, to);
  const changed = BUMPED.filter((f) => next[f] !== read[f]);
  for (const f of changed) writeFileSync(join(root, f), next[f]);
  // The catalog reads VERSION at import, so it runs in its own process, after version.ts is written.
  const catalog = Bun.spawnSync(["bun", "--no-env-file", "run", join(root, "scripts/catalog.ts")], { cwd: root, stdout: "inherit", stderr: "inherit" });
  if (catalog.exitCode !== 0) throw new Error("scripts/catalog.ts failed: the version files are written, the catalog is not");
  console.log(changed.length ? `rightnow ${VERSION} -> ${to}: ${changed.join(", ")} and the catalog` : `rightnow is already ${to}: nothing changed`);
}
