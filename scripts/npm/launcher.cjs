#!/usr/bin/env node
// The `rightnow` command of the npm package @rightnowai/cli. The CLI itself is a standalone binary; npm installs the
// one for this machine as an optional package (@rightnowai/cli-<platform>), and this file only finds it and runs it
// with the same arguments, standard streams and exit code. It reads nothing else and sends nothing.
"use strict";
const { spawn } = require("node:child_process");
const { chmodSync, readFileSync, statSync } = require("node:fs");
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

module.exports = { platformFor };
if (require.main === module) run();
