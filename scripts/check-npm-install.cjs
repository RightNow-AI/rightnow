"use strict";
// Run from independently reviewed source. Read an ordinary npm layout without
// importing its JavaScript, loading its native program or contacting a registry.
const { createHash, createPublicKey, verify } = require("node:crypto");
const { createReadStream, readFileSync, realpathSync, statSync } = require("node:fs");
const { createRequire } = require("node:module");
const { basename, dirname, isAbsolute, join, relative, resolve, sep } = require("node:path");

class Mismatch extends Error {}
function check(value, reason) {
  if (!value) throw new Mismatch(reason);
}

function platform() {
  const { platform: system, arch } = process;
  check(["arm64", "x64"].includes(arch), "Unsupported Node architecture.");
  if (system === "win32") return "windows-x64";
  if (system === "darwin") return "darwin-" + arch;
  check(system === "linux", "Unsupported operating system.");
  const header = process.report.getReport().header;
  check(header, "Cannot identify the Linux runtime.");
  return "linux-" + arch + (header.glibcVersionRuntime ? "" : "-musl");
}

async function checkInstall(directory, version, list, pem) {
  check(directory && /^\d+\.\d+\.\d+$/.test(version) && list && pem,
    "Expected a package directory, version, approved SHA256SUMS and trusted public key file.");
  const entry = resolve(directory);
  const scoped = basename(entry) === "cli" && basename(dirname(entry)) === "@rightnowai";
  const modules = scoped ? dirname(dirname(entry)) : dirname(entry);
  check(basename(modules) === "node_modules" && (scoped || basename(entry) === "rightnow-cli"),
    "Choose the installed rightnow-cli or @rightnowai/cli directory under node_modules.");
  const root = realpathSync(modules);
  const within = path => {
    const part = relative(root, realpathSync(path));
    return part !== ".." && !part.startsWith(".." + sep) && !isAbsolute(part);
  };
  function regular(path, max) {
    const info = statSync(path);
    check(info.isFile() && info.size <= max, "A required installation file is missing or invalid.");
    return path;
  }
  function file(path, max = Number.MAX_SAFE_INTEGER) {
    check(within(path), "A selected file is outside this installation.");
    return regular(path, max);
  }
  function manifest(path, name) {
    const data = JSON.parse(readFileSync(file(path, 1 << 20), "utf8"));
    check(data.name === name && data.version === version, "Check the name and version of " + name + ".");
    return data;
  }
  const target = platform();
  const packageName = "@rightnowai/cli-" + target;
  const command = realpathSync(file(join(entry, "bin/rightnow.js"), 1 << 20));
  if (!scoped) {
    const wrapper = manifest(join(entry, "package.json"), "rightnow-cli");
    check(wrapper.dependencies?.["@rightnowai/cli"] === version, "The wrapper requests a different launcher.");
  }
  // Follow the same parents the installed wrapper and launcher use. A nested
  // dependency can differ from an unrelated copy at the project root.
  const launcher = scoped ? command : file(createRequire(command).resolve("@rightnowai/cli/bin/rightnow.js"), 1 << 20);
  const owner = manifest(join(dirname(launcher), "../package.json"), "@rightnowai/cli");
  check(owner.optionalDependencies?.[packageName] === version, "The launcher requests a different platform package.");
  const selected = createRequire(launcher).resolve(packageName + "/package.json");
  manifest(selected, packageName);
  const bin = join(dirname(selected), "bin");
  check(!within(list) && !within(pem), "Use a checksum list and public key from outside this installation.");
  const sums = readFileSync(file(join(bin, "SHA256SUMS"), 1 << 20));
  check(sums.equals(readFileSync(regular(list, 1 << 20))), "The installed checksum list differs from the approved release.");
  function publicKey(path) {
    const text = readFileSync(path, "utf8");
    check(text.startsWith("-----BEGIN PUBLIC KEY-----"), "Expected a public key in PEM format.");
    return createPublicKey(text);
  }
  const key = publicKey(regular(pem, 4096));
  check(key.equals(publicKey(file(join(dirname(launcher), "release-key.pem"), 4096))),
    "The launcher carries a different public key.");
  const signature = readFileSync(file(join(bin, "SHA256SUMS.sig"), 64));
  check(key.asymmetricKeyType === "ed25519" && signature.length === 64 && verify(null, sums, key, signature),
    "The approved key did not verify the checksum list.");
  const name = "rightnow-" + target + (target.startsWith("windows") ? ".exe" : "");
  const entries = sums.toString("utf8").split(/\r?\n/).filter(line => line.endsWith(" " + name) || line.endsWith("*" + name));
  check(entries.length === 1 && /^[0-9a-f]{64} [ *]/.test(entries[0]) && entries[0].slice(66) === name,
    "Expected a single checksum for " + name + ".");
  const hash = createHash("sha256");
  const native = file(join(bin, target.startsWith("windows") ? "rightnow.exe" : "rightnow"));
  for await (const block of createReadStream(native)) hash.update(block);
  check(hash.digest("hex") === entries[0].slice(0, 64), "The native program differs from the signed checksum.");
  return "Native program verified for " + packageName + " " + version + ".";
}

if (require.main === module) {
  const args = process.argv.slice(2);
  checkInstall(...(args.length === 4 ? args : [])).then(line => console.log(line), error => {
    const reason = error instanceof Mismatch ? error.message : "Check the selected package files and approved inputs.";
    console.error("Verification failed. " + reason);
    process.exitCode = 1;
  });
}
