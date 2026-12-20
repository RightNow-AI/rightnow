#!/usr/bin/env node
// The `rightnow` command of the npm package @rightnowai/cli. The CLI itself is a standalone binary; npm installs the
// one for this machine as an optional package (@rightnowai/cli-<platform>), and this file finds it, checks it is the
// signed release's own, and runs it with the same arguments, standard streams and exit code. It sends nothing.
//
// The check: the platform package carries the release's SHA256SUMS and SHA256SUMS.sig, and
// this package carries the release key the installers pin (bin/release-key.pem, written by scripts/npm-pack.ts from
// scripts/install.sh). Before every start the signature must verify with that key and the binary's sha256 must be the
// one SHA256SUMS signs for this platform; anything else refuses to run, with no switch to skip it. Hashing the binary
// costs about 45 ms (80 MB, read in 1 MiB pieces).
"use strict";
const { spawn } = require("node:child_process");
const { createHash, createPublicKey, verify } = require("node:crypto");
const { chmodSync, closeSync, openSync, readFileSync, readSync, statSync } = require("node:fs");
const { dirname, join } = require("node:path");

function isMusl() {
  try {
    const report = process.report && process.report.getReport();
    const header = report && (typeof report === "string" ? JSON.parse(report) : report).header;
    if (header) return !header.glibcVersionRuntime;
  } catch (_) {}
  try {
    return readFileSync("/usr/bin/ldd", "utf8").includes("musl");
  } catch (_) {
    return false;
  }
}

/** The release platform for a Node platform and arch, or null when no binary is built for it. */
function platformFor(platform, arch, musl) {
  if (platform === "linux" && (arch === "x64" || arch === "arm64")) return `linux-${arch}${musl ? "-musl" : ""}`;
  if (platform === "darwin" && (arch === "x64" || arch === "arm64")) return `darwin-${arch}`;
  // Windows on Arm runs the x64 build under emulation.
  if (platform === "win32" && (arch === "x64" || arch === "arm64")) return "windows-x64";
  return null;
}

/** The sha256 of a file, read in pieces so the binary is never held in memory whole. */
function sha256File(file) {
  const hash = createHash("sha256");
  const fd = openSync(file, "r");
  try {
    const piece = Buffer.allocUnsafe(1 << 20);
    for (let n = readSync(fd, piece, 0, piece.length, null); n > 0; n = readSync(fd, piece, 0, piece.length, null)) hash.update(piece.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

/**
 * Why the binary at `bin` is not the signed release's own for `target`, or null when it is: SHA256SUMS and its .sig sit
 * beside the binary, the signature verifies with the release key, and SHA256SUMS signs exactly this binary's sha256.
 */
function unsignedReason(bin, target, keyPem) {
  const dir = dirname(bin);
  let sums;
  let sig;
  try {
    sums = readFileSync(join(dir, "SHA256SUMS"));
    sig = readFileSync(join(dir, "SHA256SUMS.sig"));
  } catch (_) {
    return "its SHA256SUMS or SHA256SUMS.sig is missing";
  }
  let signed = false;
  try {
    signed = sig.length === 64 && verify(null, sums, createPublicKey(keyPem), sig);
  } catch (_) {
    signed = false;
  }
  if (!signed) return "its SHA256SUMS is not signed by the RightNow release key";
  const name = `rightnow-${target}${target.startsWith("windows") ? ".exe" : ""}`;
  const want = sums.toString("utf8").split("\n").map((line) => /^([0-9a-f]{64}) [ *](\S+)$/.exec(line.replace(/\r$/, ""))).find((m) => m && m[2] === name);
  if (!want) return `its SHA256SUMS names no ${name}`;
  if (sha256File(bin) !== want[1]) return `its sha256 is not the one SHA256SUMS signs for ${name}`;
  return null;
}

/**
 * Why the platform package is not this release's own, or null when both package.json files name one version: npm pins
 * each platform package to the command's exact version, so any other is a broken or changed install.
 */
function versionReason(ownManifest, platformManifest) {
  let own;
  let theirs;
  try {
    own = JSON.parse(readFileSync(ownManifest, "utf8")).version;
  } catch (_) {
    return "this command's own package.json cannot be read";
  }
  try {
    theirs = JSON.parse(readFileSync(platformManifest, "utf8")).version;
  } catch (_) {
    return "its package.json cannot be read";
  }
  if (typeof own !== "string" || own !== theirs) return `it is version ${String(theirs)} and this command is ${String(own)}`;
  return null;
}

/**
 * The names Bun reads from the environment before the binary's own code starts (BUN_RUNTIME_ENV in
 * src/core/packages.ts). The binary carries the Bun runtime and no compile flag turns them off: a preload BUN_OPTIONS names
 * that is not there stops every command, and BUN_BE_BUN starts the binary as Bun itself.
 */
const BUN_RUNTIME_ENV = ["BUN_OPTIONS", "BUN_BE_BUN"];

/** The environment the binary starts with: this one without BUN_RUNTIME_ENV, in any case of the name, and nothing else changed. */
function childEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!BUN_RUNTIME_ENV.includes(k.toUpperCase())) out[k] = v;
  return out;
}

/** The platform package's package.json and binary. */
function platformPaths(target) {
  const manifest = require.resolve(`@rightnowai/cli-${target}/package.json`);
  return { manifest, bin: join(dirname(manifest), "bin", target.startsWith("windows") ? "rightnow.exe" : "rightnow") };
}

function run() {
  // Both package names share this launcher. A dependency path cannot identify the person's package or install scope.
  const repair = "Use the same package manager to reinstall the original package or alias in the same location.";
  const target = platformFor(process.platform, process.arch, process.platform === "linux" && isMusl());
  if (!target) {
    process.stderr.write(`rightnow: no build for ${process.platform} ${process.arch}. Builds: Linux x64 and arm64 (glibc or musl), macOS x64 and arm64, Windows x64.\n`);
    return process.exit(1);
  }
  let bin;
  let manifest;
  let mode;
  try {
    ({ bin, manifest } = platformPaths(target));
    mode = statSync(bin).mode;
  } catch (_) {
    process.stderr.write(`rightnow: the package @rightnowai/cli-${target} is missing. ${repair} Include optional dependencies by removing --no-optional or --omit=optional.\n`);
    return process.exit(1);
  }
  const versionWhy = versionReason(join(__dirname, "..", "package.json"), manifest);
  if (versionWhy) {
    process.stderr.write(`rightnow: not started: @rightnowai/cli-${target} is not this release's own (${versionWhy}). ${repair}\n`);
    return process.exit(1);
  }
  // A package packed on a file system with no executable bit arrives as 0644. A failed chmod is its own message: the
  // package is there, and reinstalling as the same user would not help.
  if (target !== "windows-x64" && (mode & 0o111) === 0) {
    try {
      chmodSync(bin, 0o755);
    } catch (e) {
      process.stderr.write(`rightnow: ${bin} is not executable and this user cannot change it (${e && e.code}). Run rightnow once as the user that installed it, or: chmod +x ${bin}\n`);
      return process.exit(1);
    }
  }
  let keyPem;
  try {
    keyPem = readFileSync(join(__dirname, "release-key.pem"), "utf8");
  } catch (_) {
    process.stderr.write(`rightnow: this package's release key (bin/release-key.pem) is missing, so no binary can be checked. ${repair}\n`);
    return process.exit(1);
  }
  const why = unsignedReason(bin, target, keyPem);
  if (why) {
    process.stderr.write(`rightnow: not started: the binary in @rightnowai/cli-${target} is not the signed RightNow release (${why}). ${repair}\n`);
    return process.exit(1);
  }
  // Windows refuses a file it cannot run at once (spawn throws, no error event): the same message as the event below.
  let child;
  try {
    child = spawn(bin, process.argv.slice(2), { stdio: "inherit", env: childEnv(process.env) });
  } catch (err) {
    process.stderr.write(`rightnow: could not start ${bin}: ${err && err.message}\n`);
    return process.exit(1);
  }
  // A terminal's Ctrl-C reaches the binary itself (same process group); a signal sent to this process alone is passed
  // on. The terminal is judged from the descriptors, without opening process.stdin. On Windows a forwarded SIGINT
  // kills the child outright, and the console already delivers Ctrl-C to it, so SIGINT is never forwarded there.
  const tty = require("node:tty");
  const fromTerminal = tty.isatty(0) || tty.isatty(2);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      if (signal === "SIGINT" && (fromTerminal || process.platform === "win32")) return;
      try { child.kill(signal); } catch (_) {}
    });
  }
  child.on("error", (err) => {
    process.stderr.write(`rightnow: could not start ${bin}: ${err.message}\n`);
    process.exit(1);
  });
  child.on("exit", (code, signal) => {
    if (signal) {
      process.removeAllListeners(signal);
      process.kill(process.pid, signal);
    } else process.exit(code === null ? 1 : code);
  });
}

// run is exported for the npm package rightnow-cli, whose bin is only `require("@rightnowai/cli/bin/rightnow.js").run()`:
// both names start this one launcher. A require alone starts nothing.
module.exports = { BUN_RUNTIME_ENV, childEnv, platformFor, run, sha256File, unsignedReason, versionReason };
if (require.main === module) run();
