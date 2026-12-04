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

function binaryPath(target) {
  const pkg = `@rightnowai/cli-${target}`;
  const file = target.startsWith("windows") ? "rightnow.exe" : "rightnow";
  return join(dirname(require.resolve(`${pkg}/package.json`)), "bin", file);
}

function run() {
  const target = platformFor(process.platform, process.arch, process.platform === "linux" && isMusl());
  if (!target) {
    process.stderr.write(`rightnow: no build for ${process.platform} ${process.arch}. Builds: Linux x64 and arm64 (glibc or musl), macOS x64 and arm64, Windows x64.\n`);
    return process.exit(1);
  }
  let bin;
  let mode;
  try {
    bin = binaryPath(target);
    mode = statSync(bin).mode;
  } catch (_) {
    process.stderr.write(`rightnow: the package @rightnowai/cli-${target} is missing. Reinstall without --no-optional or --omit=optional: npm i -g @rightnowai/cli\n`);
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
    process.stderr.write("rightnow: this package's release key (bin/release-key.pem) is missing, so no binary can be checked. Reinstall: npm i -g @rightnowai/cli\n");
    return process.exit(1);
  }
  const why = unsignedReason(bin, target, keyPem);
  if (why) {
    process.stderr.write(`rightnow: not started: the binary in @rightnowai/cli-${target} is not the signed RightNow release (${why}). Reinstall: npm i -g @rightnowai/cli, or use the signed installer: curl -fsSL https://www.rightnowai.co/cli/install.sh | sh\n`);
    return process.exit(1);
  }
  const child = spawn(bin, process.argv.slice(2), { stdio: "inherit" });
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

module.exports = { platformFor, sha256File, unsignedReason };
if (require.main === module) run();
