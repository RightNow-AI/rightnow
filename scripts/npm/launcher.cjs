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
 * The length that a program's own header names (ELF, Mach-O or PE, 64 bit), or 0 for a file that is none of them. `head`
 * is the start of the file; a RangeError says that the header goes on behind it.
 */
function namedLength(head) {
  const u64 = (at) => Number(head.readBigUInt64LE(at));
  let end = 0;
  if (head.readUInt32BE(0) === 0x7f454c46) return u64(40) + head.readUInt16LE(58) * head.readUInt16LE(60);
  if (head.readUInt32LE(0) === 0xfeedfacf) {
    for (let left = head.readUInt32LE(16), at = 32; left > 0; left--) {
      const step = head.readUInt32LE(at + 4);
      if (step < 8) break;
      if (head.readUInt32LE(at) === 0x19) end = Math.max(end, u64(at + 40) + u64(at + 48));
      at += step;
    }
  } else if (head.readUInt16LE(0) === 0x5a4d) {
    const pe = head.readUInt32LE(60);
    const first = pe + 24 + head.readUInt16LE(pe + 20);
    for (let i = head.readUInt16LE(pe + 6) - 1; i >= 0; i--) end = Math.max(end, head.readUInt32LE(first + i * 40 + 16) + head.readUInt32LE(first + i * 40 + 20));
  }
  return end;
}

/**
 * Whether the program file ends before its own header says it ends, as npm leaves it on a full disk while it reports
 * success. It only picks the words of a refusal that stands already: no answer of it starts a program.
 */
function cutOff(bin) {
  try {
    const { size } = statSync(bin);
    const head = Buffer.alloc(Math.min(size, 1 << 16));
    const fd = openSync(bin, "r");
    try { readSync(fd, head, 0, head.length, 0); } finally { closeSync(fd); }
    try { return namedLength(head) > size; } catch (_) { return head.length === size; }
  } catch (_) {
    return false;
  }
}

/** Whether the program file runs or is held open now: the system then gives nobody a handle that could write. Nothing is written. */
function inUse(bin) {
  try {
    closeSync(openSync(bin, "r+"));
    return false;
  } catch (e) {
    return Boolean(e) && (e.code === "EBUSY" || e.code === "ETXTBSY");
  }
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

// Both package names share this launcher. A dependency path cannot identify the person's package or install scope.
const repair = "Use the same package manager to reinstall the original package or alias in the same location.";
// In a project the same install line alone answers "up to date" and leaves a cut copy as it is, so it is uninstalled first.
const again = "Check that the disk has room, then uninstall rightnow and install it again the same way.";
const inUseFirst = "It is open now, and an update beside an open rightnow can leave this: close your coding tool first. ";
const failures = {
  unsupported_platform: ["RightNow has no build for this platform.", "Use Linux or macOS on x64 or arm64, or Windows on x64."],
  platform_package_missing: ["The RightNow platform package is missing.", repair + " Include optional dependencies."],
  install_unfinished: ["This copy of RightNow is not whole: an install or update did not finish.", again],
  version_check_failed: ["The launcher could not confirm that both packages have the same version.", repair],
  not_executable: ["The RightNow program is not executable.", "Check execute permissions with the user who installed it."],
  release_key_missing: ["The RightNow release key is unavailable.", repair],
  verification_failed: ["The launcher could not verify the signed RightNow release.", repair],
  start_failed: ["The launcher could not start RightNow.", "Check that the installed program can run on this machine."],
};

// This file ships by itself. Match main.ts, core/args.ts and core/agent.ts
// without loading the unavailable CLI or interpreting arguments after --.
function fail(reason, human, first = "", instead) {
  const argv = (process.argv || []).slice(2);
  const end = argv.indexOf("--");
  const head = end < 0 ? argv : argv.slice(0, end);
  const asked = name => head.some(a => a === "--" + name ||
    (a.startsWith("--" + name + "=") && !["false", "0"].includes(a.slice(name.length + 3))));
  const agent = process.env.AI_AGENT;
  const inAgent = process.env.CLAUDECODE === "1" || (typeof agent === "string" && agent.length > 0 && agent.length <= 200);
  const bareVersion = argv.length === 1 && argv[0] === "--version";
  if (!asked("json") && (!inAgent || asked("human") || bareVersion)) {
    process.stderr.write(human);
    return process.exit(1);
  }
  const [message, hint] = failures[reason];
  // MCP reserves stdout for protocol messages. Config and help are ordinary CLI reads.
  const server = head.find(a => !a.startsWith("-")) === "mcp" && !asked("config") && !asked("help") && !head.includes("-h");
  const stream = server ? process.stderr : process.stdout;
  const result = {
    ok: false, command: "launcher", schema: "rightnow-cli-result.v1", exit: 1,
    error: { code: "launcher_failed", message, hint: instead || first + hint, exit: 1, retry_safe: false, data: { reason } },
  };
  // Allow a pipe to drain before Node exits. A closed reader still gets exit 1.
  process.exitCode = 1;
  stream.once?.("error", () => process.exit(1));
  stream.write(JSON.stringify(result) + "\n");
}

function unfinished(what) {
  return fail("install_unfinished", `rightnow: not started: this copy is not whole (${what}): an install or update did not finish. ${again}\n`);
}

// Linux inside Windows (WSL) finds Windows' own npm where the Linux has none. That one installs for Windows, whatever the
// system it is typed in, and the same install again would give the same copy.
function laidOnWindows(target) {
  if (target === "windows-x64") return false;
  try {
    platformPaths("windows-x64");
    return true;
  } catch (_) {
    return false;
  }
}
const forWindows = "This copy was installed with the Node of Windows, so it holds the program for Windows alone. Run this line here: curl -fsSL https://www.rightnowai.co/cli/install.sh | sh";

function run() {
  const target = platformFor(process.platform, process.arch, process.platform === "linux" && isMusl());
  if (!target) {
    return fail("unsupported_platform", `rightnow: no build for ${process.platform} ${process.arch}. Builds: Linux x64 and arm64 (glibc or musl), macOS x64 and arm64, Windows x64.\n`);
  }
  let bin;
  let manifest;
  let mode;
  try {
    ({ bin, manifest } = platformPaths(target));
    mode = statSync(bin).mode;
  } catch (e) {
    // The package is there and the program in it is not.
    if (bin && e && e.code === "ENOENT") return unfinished("its program is missing");
    if (laidOnWindows(target)) {
      return fail("platform_package_missing", `rightnow: ${forWindows}\n`, "", forWindows);
    }
    return fail("platform_package_missing", `rightnow: the package @rightnowai/cli-${target} is missing. ${repair} Include optional dependencies by removing --no-optional or --omit=optional.\n`);
  }
  let versionWhy;
  try {
    versionWhy = versionReason(join(__dirname, "..", "package.json"), manifest);
  } catch (_) {
    versionWhy = "the package version cannot be read";
  }
  if (versionWhy) {
    return fail("version_check_failed", `rightnow: not started: @rightnowai/cli-${target} is not this release's own (${versionWhy}). ${repair}\n`);
  }
  // A package packed on a file system with no executable bit arrives as 0644. A failed chmod is its own message: the
  // package is there, and reinstalling as the same user would not help.
  if (target !== "windows-x64" && (mode & 0o111) === 0) {
    try {
      chmodSync(bin, 0o755);
    } catch (e) {
      return fail("not_executable", `rightnow: ${bin} is not executable and this user cannot change it (${e && e.code}). Run rightnow once as the user that installed it, or: chmod +x ${bin}\n`);
    }
  }
  let keyPem;
  try {
    keyPem = readFileSync(join(__dirname, "release-key.pem"), "utf8");
  } catch (_) {
    return fail("release_key_missing", `rightnow: this package's release key (bin/release-key.pem) is missing, so no binary can be checked. ${repair}\n`);
  }
  let why;
  try {
    why = unsignedReason(bin, target, keyPem);
  } catch (_) {
    why = "the binary could not be checked";
  }
  if (why) {
    // Refused, whatever the next two lines find: they only say which step helps.
    if (cutOff(bin)) return unfinished("its program is cut off");
    const first = inUse(bin) ? inUseFirst : "";
    return fail("verification_failed", `rightnow: not started: the binary in @rightnowai/cli-${target} is not the signed RightNow release (${why}). ${first}${repair}\n`, first);
  }
  // Windows refuses a file it cannot run at once (spawn throws, no error event): the same message as the event below.
  let child;
  try {
    // windowsHide: started by a program without a console, as many coding agents are, Windows would open a black window
    // of its own for it. In a terminal nothing changes: the program shares that terminal.
    child = spawn(bin, process.argv.slice(2), { stdio: "inherit", windowsHide: true, env: childEnv(process.env) });
  } catch (err) {
    return fail("start_failed", `rightnow: could not start ${bin}: ${err && err.message}\n`);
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
    fail("start_failed", `rightnow: could not start ${bin}: ${err.message}\n`);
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
module.exports = { BUN_RUNTIME_ENV, childEnv, cutOff, platformFor, run, sha256File, unsignedReason, versionReason };
if (require.main === module) run();
