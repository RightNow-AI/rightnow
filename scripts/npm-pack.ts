/**
 * Writes the npm packages of a built and signed release (dist/, from build.ts and the signing step) as tarballs in
 * dist/npm/, ready for `npm publish <file>.tgz`:
 *
 *   @rightnowai/cli             the `rightnow` command: a small Node launcher (scripts/npm/launcher.cjs) that runs the
 *                               binary of this machine, found among its optional dependencies, and the release key the
 *                               installers pin (bin/release-key.pem), which the launcher checks the binary against
 *   @rightnowai/cli-<platform>  one per release platform: that binary, with the release's SHA256SUMS and its signature
 *                               beside it, and os, cpu and libc so npm installs just the one that fits
 *   rightnow-cli                the name the install lines print: a bin that starts @rightnowai/cli's launcher, and that
 *                               package as its one dependency at the exact same version (no binary, no key); written last
 *
 *   bun run scripts/npm-pack.ts [--version <x.y.z>] [--pypi]
 *
 * --version packs another signed release than this checkout's own (the public repository packs the version it is told);
 * --pypi says PyPI is one of the release's channels, so the README names it (scripts/package-readme.ts). No package has
 * a scripts field: nothing runs at install.
 *
 * It runs the same release check as the upload to the download host first (scripts/release-check.ts): every byte
 * packed is the signed release's own. The tarballs are written here, not by `npm pack`, so each file's mode is the one set below on any
 * machine (npm on Windows packs everything 0644, and the binaries would lose their executable bit).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE, SOURCE_URL } from "../src/core/packages.ts";
import { VERSION } from "../src/core/version.ts";
import { packageReadme } from "./package-readme.ts";
import { checkRelease, pinnedKey } from "./release-check.ts";
import { binaryName, TARGETS, versionArg } from "./targets.ts";
import { tgz } from "./tgz.ts";

const SCOPE = "@rightnowai";
if (NPM_PACKAGE !== `${SCOPE}/cli`) throw new Error(`npm-pack writes ${SCOPE}/cli, and src/core/packages.ts names ${NPM_PACKAGE}`);
/** Where npm links each package: the public source, which is also its home page. */
const REPOSITORY = { type: "git", url: `git+${SOURCE_URL}.git` };
const HOMEPAGE = `${SOURCE_URL}#readme`;
const root = join(import.meta.dir, "..");

const OS: Record<string, string> = { linux: "linux", darwin: "darwin", windows: "win32" };
export function platformManifest(platform: string, version: string = VERSION): Record<string, unknown> {
  const [os, cpu, libc] = platform.split("-") as [string, string, string | undefined];
  return {
    name: `${SCOPE}/cli-${platform}`,
    version,
    description: `The rightnow binary for ${platform}. Installed by ${SCOPE}/cli; not used on its own.`,
    license: "UNLICENSED",
    homepage: HOMEPAGE,
    repository: REPOSITORY,
    os: [OS[os]],
    cpu: os === "windows" ? ["x64", "arm64"] : [cpu],
    ...(os === "linux" ? { libc: [libc === "musl" ? "musl" : "glibc"] } : {}),
    files: ["bin/", "THIRD-PARTY-NOTICES.txt"],
    preferUnplugged: true,
  };
}

export function mainManifest(version: string = VERSION): Record<string, unknown> {
  return {
    name: `${SCOPE}/cli`,
    version,
    description: "The rightnow command: trace, kit, serve and verify for RightNow optimizations.",
    license: "UNLICENSED",
    homepage: HOMEPAGE,
    repository: REPOSITORY,
    bin: { rightnow: "bin/rightnow.js" },
    files: ["bin/", "THIRD-PARTY-NOTICES.txt"],
    engines: { node: ">=18" },
    optionalDependencies: Object.fromEntries(Object.keys(TARGETS).map((p) => [`${SCOPE}/cli-${p}`, version])),
  };
}

/**
 * rightnow-cli, the name the install lines print: no binary, no key, no code of its own. Its bin is this fixed text, and
 * its one dependency is @rightnowai/cli at exactly the same version, so that package's launcher checks every start.
 */
export const PLAIN_BIN = '#!/usr/bin/env node\n"use strict";\nrequire("@rightnowai/cli/bin/rightnow.js").run();\n';
export function plainManifest(version: string = VERSION): Record<string, unknown> {
  return {
    name: NPM_PLAIN_PACKAGE,
    version,
    description: `The rightnow command: trace, kit, serve and verify for RightNow optimizations. The same command as ${SCOPE}/cli.`,
    license: "UNLICENSED",
    homepage: HOMEPAGE,
    repository: REPOSITORY,
    bin: { rightnow: "bin/rightnow.js" },
    files: ["bin/", "THIRD-PARTY-NOTICES.txt"],
    engines: { node: ">=18" },
    dependencies: { [`${SCOPE}/cli`]: version },
  };
}

/** The tarball file name npm itself would give a package. */
export const tarballName = (name: string, version: string = VERSION): string => `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`;

/** Checks the release in dist, then writes every package's tarball into dist/npm; the platform packages come first. */
export function packRelease(dist: string, installerText: string, opts: { version?: string; pypi?: boolean } = {}): string[] {
  const version = opts.version ?? VERSION;
  const release = checkRelease(dist, installerText, version);
  const out = join(dist, "npm");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const text = (s: string) => Buffer.from(s);
  const json = (o: unknown) => text(JSON.stringify(o, null, 2) + "\n");
  const notices = release.read("THIRD-PARTY-NOTICES.txt");
  // The launcher takes the signature as its 64 raw bytes; a release may hold it as base64 text (release-check.ts).
  const rawSig = release.sig.length === 64 ? release.sig : Buffer.from(release.sig.toString("utf8").trim(), "base64");
  const written: string[] = [];
  const write = (name: string, entries: Parameters<typeof tgz>[0]) => {
    const file = join(out, tarballName(name, version));
    writeFileSync(file, tgz(entries));
    written.push(file);
  };
  for (const p of Object.keys(TARGETS)) {
    write(`${SCOPE}/cli-${p}`, [
      { path: "package.json", bytes: json(platformManifest(p, version)), mode: 0o644 },
      { path: "README.md", bytes: text(`The \`rightnow\` binary for ${p}. Install the command with \`npm i -g ${SCOPE}/cli\`.\n`), mode: 0o644 },
      { path: "THIRD-PARTY-NOTICES.txt", bytes: notices, mode: 0o644 },
      { path: `bin/${p.startsWith("windows") ? "rightnow.exe" : "rightnow"}`, bytes: release.read(binaryName(p)), mode: 0o755 },
      { path: "bin/SHA256SUMS", bytes: release.sumsBytes, mode: 0o644 },
      { path: "bin/SHA256SUMS.sig", bytes: rawSig, mode: 0o644 },
    ]);
  }
  write(`${SCOPE}/cli`, [
    { path: "package.json", bytes: json(mainManifest(version)), mode: 0o644 },
    { path: "README.md", bytes: text(packageReadme({ version, pypi: opts.pypi === true })), mode: 0o644 },
    { path: "THIRD-PARTY-NOTICES.txt", bytes: notices, mode: 0o644 },
    { path: "bin/rightnow.js", bytes: readFileSync(join(import.meta.dir, "npm/launcher.cjs")), mode: 0o755 },
    { path: "bin/release-key.pem", bytes: text(pinnedKey(installerText).key.export({ type: "spki", format: "pem" }).toString()), mode: 0o644 },
  ]);
  // Last: it needs the command package above at its exact version.
  write(NPM_PLAIN_PACKAGE, [
    { path: "package.json", bytes: json(plainManifest(version)), mode: 0o644 },
    { path: "README.md", bytes: text(packageReadme({ version, pypi: opts.pypi === true })), mode: 0o644 },
    { path: "THIRD-PARTY-NOTICES.txt", bytes: notices, mode: 0o644 },
    { path: "bin/rightnow.js", bytes: text(PLAIN_BIN), mode: 0o755 },
  ]);
  return written;
}

if (import.meta.main) {
  const dist = process.env.RIGHTNOW_DIST ?? join(root, "dist");
  const version = versionArg();
  const written = packRelease(dist, readFileSync(join(root, "scripts/install.sh"), "utf8"), { version, pypi: process.argv.includes("--pypi") });
  console.log(`rightnow ${version}: the signed release is checked; ${written.length} npm tarballs, platform packages first:`);
  for (const file of written) console.log(`  ${file}`);
}
