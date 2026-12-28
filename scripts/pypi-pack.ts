/**
 * Writes the PyPI wheels of a built and signed release, one per platform, into
 * dist/pypi/:
 *
 *   bun run scripts/pypi-pack.ts [--version <x.y.z>]
 *
 * It runs the release check first (scripts/release-check.ts): every byte packed is the signed release's own. Each wheel
 * holds that platform's binary unchanged at <dist>.data/scripts/rightnow (rightnow.exe on Windows), mode 0755, which pip,
 * pipx and uv install as the `rightnow` command, and a .dist-info with METADATA 2.4 (its description is the package
 * README, scripts/package-readme.ts), WHEEL, the third-party notices as the licence file and RECORD, written last. No
 * Python code, no .pth file, no entry point: nothing runs at install.
 *
 * The platform tag comes from the binary's own bytes, never from a table: the highest GLIBC_2.N the ELF needs (its
 * version-needs section), musllinux_1_2 for a musl build (its interpreter is ld-musl), the minimum macOS version of the
 * Mach-O (LC_BUILD_VERSION), the two Windows names for the PE. A binary of the wrong machine, or one whose floor cannot be
 * read, refuses the pack. pip checks no signature at install: what binds a wheel to the release is this check at pack
 * time, PyPI's attestation of the publishing workflow, and verify-packages.py before upload.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DESCRIPTION, DOCS_URL, KEYWORDS, NPM_PACKAGE, PYPI_PACKAGE, SOURCE_URL } from "../src/core/packages.ts";
import { VERSION } from "../src/core/version.ts";
import { packageReadme } from "./package-readme.ts";
import { checkRelease } from "./release-check.ts";
import { binaryName, DOWNLOAD_BASE, TARGETS, versionArg } from "./targets.ts";
import { zip, type ZipEntry } from "./zip.ts";

const root = join(import.meta.dir, "..");

/** What a binary says it needs, read from its own headers. */
export type Floor =
  | { kind: "glibc"; machine: "x86_64" | "aarch64"; glibcMinor: number }
  | { kind: "musl"; machine: "x86_64" | "aarch64" }
  | { kind: "macos"; machine: "x86_64" | "arm64"; major: number; minor: number }
  | { kind: "windows"; machine: "amd64" };

const ELF_MACHINE: Record<number, "x86_64" | "aarch64"> = { 0x3e: "x86_64", 0xb7: "aarch64" };

/** An ELF64 little-endian file's machine, interpreter and highest GLIBC_2.N version need. */
export function readElf(b: Buffer): { machine: "x86_64" | "aarch64"; interp: string; glibcMinor: number | null } {
  if (b.readUInt32BE(0) !== 0x7f454c46 || b[4] !== 2 || b[5] !== 1) throw new Error("not a 64-bit little-endian ELF");
  const machine = ELF_MACHINE[b.readUInt16LE(0x12)];
  if (!machine) throw new Error(`ELF machine 0x${b.readUInt16LE(0x12).toString(16)} is not one we build`);
  const phoff = Number(b.readBigUInt64LE(0x20));
  const phentsize = b.readUInt16LE(0x36);
  const phnum = b.readUInt16LE(0x38);
  let interp = "";
  for (let i = 0; i < phnum; i++) {
    const p = phoff + i * phentsize;
    if (b.readUInt32LE(p) !== 3) continue; // PT_INTERP
    const off = Number(b.readBigUInt64LE(p + 8));
    const size = Number(b.readBigUInt64LE(p + 32));
    interp = b.subarray(off, off + size).toString("latin1").replace(/\0+$/, "");
  }
  const shoff = Number(b.readBigUInt64LE(0x28));
  const shentsize = b.readUInt16LE(0x3a);
  const shnum = b.readUInt16LE(0x3c);
  const section = (i: number) => {
    const s = shoff + i * shentsize;
    return { type: b.readUInt32LE(s + 4), offset: Number(b.readBigUInt64LE(s + 24)), size: Number(b.readBigUInt64LE(s + 32)), link: b.readUInt32LE(s + 40), info: b.readUInt32LE(s + 44) };
  };
  let glibcMinor: number | null = null;
  for (let i = 0; i < shnum; i++) {
    const s = section(i);
    if (s.type !== 0x6ffffffe) continue; // SHT_GNU_verneed
    const strtab = section(s.link);
    const name = (o: number) => {
      const start = strtab.offset + o;
      return b.subarray(start, b.indexOf(0, start)).toString("latin1");
    };
    let vn = s.offset;
    for (let n = 0; n < s.info; n++) {
      const cnt = b.readUInt16LE(vn + 2);
      let aux = vn + b.readUInt32LE(vn + 8);
      for (let a = 0; a < cnt; a++) {
        const m = /^GLIBC_2\.(\d+)/.exec(name(b.readUInt32LE(aux + 8)));
        if (m) glibcMinor = Math.max(glibcMinor ?? 0, Number(m[1]));
        aux += b.readUInt32LE(aux + 12);
      }
      const next = b.readUInt32LE(vn + 12);
      if (!next) break;
      vn += next;
    }
  }
  return { machine, interp, glibcMinor };
}

/** A 64-bit Mach-O file's machine and minimum macOS version. */
export function readMachO(b: Buffer): { machine: "x86_64" | "arm64"; major: number; minor: number } {
  if (b.readUInt32LE(0) !== 0xfeedfacf) throw new Error("not a 64-bit little-endian Mach-O");
  const cpu = b.readUInt32LE(4);
  const machine = cpu === 0x01000007 ? "x86_64" : cpu === 0x0100000c ? "arm64" : null;
  if (!machine) throw new Error(`Mach-O cpu 0x${cpu.toString(16)} is not one we build`);
  const ncmds = b.readUInt32LE(16);
  let at = 32;
  for (let i = 0; i < ncmds; i++) {
    const cmd = b.readUInt32LE(at);
    const version = cmd === 0x32 ? b.readUInt32LE(at + 12) : cmd === 0x24 ? b.readUInt32LE(at + 8) : null; // LC_BUILD_VERSION, LC_VERSION_MIN_MACOSX
    if (version !== null && (cmd !== 0x32 || b.readUInt32LE(at + 8) === 1)) return { machine, major: version >>> 16, minor: (version >>> 8) & 0xff };
    at += b.readUInt32LE(at + 4);
  }
  throw new Error("the Mach-O names no minimum macOS version");
}

/** What the binary for `platform` needs, read from its bytes and held to the platform's machine and C library. */
export function floorOf(platform: string, b: Buffer): Floor {
  const [os, cpu, libc] = platform.split("-") as [string, string, string | undefined];
  if (os === "windows") {
    if (b.toString("latin1", 0, 2) !== "MZ") throw new Error(`${platform}: not a PE file`);
    const pe = b.readUInt32LE(0x3c);
    if (b.readUInt32BE(pe) !== 0x50450000 || b.readUInt16LE(pe + 4) !== 0x8664) throw new Error(`${platform}: not an x64 PE file`);
    return { kind: "windows", machine: "amd64" };
  }
  if (os === "darwin") {
    const m = readMachO(b);
    if (m.machine !== (cpu === "arm64" ? "arm64" : "x86_64")) throw new Error(`${platform}: the Mach-O is for ${m.machine}`);
    return { kind: "macos", ...m };
  }
  const e = readElf(b);
  if (e.machine !== (cpu === "arm64" ? "aarch64" : "x86_64")) throw new Error(`${platform}: the ELF is for ${e.machine}`);
  if (libc === "musl") {
    if (!e.interp.includes("ld-musl")) throw new Error(`${platform}: the ELF's interpreter is ${JSON.stringify(e.interp)}, not musl's`);
    return { kind: "musl", machine: e.machine };
  }
  if (!e.interp.includes("ld-linux")) throw new Error(`${platform}: the ELF's interpreter is ${JSON.stringify(e.interp)}, not glibc's`);
  if (e.glibcMinor === null) throw new Error(`${platform}: the ELF names no GLIBC_2.N it needs, so its floor cannot be read`);
  return { kind: "glibc", machine: e.machine, glibcMinor: e.glibcMinor };
}

/**
 * The wheel platform tag for a floor. pip reads macOS 11 and later as major versions only, so a minor rounds up. glibc 2.17
 * has a second, older name: the pip that Ubuntu 20.04 and Amazon Linux 2 come with reads that one alone, and says "from
 * versions: none" without it. Windows on Arm runs the x64 program, and a Python built for Arm looks for a wheel of its own
 * name there.
 */
export function platformTag(f: Floor): string {
  switch (f.kind) {
    case "glibc": return `manylinux_2_${f.glibcMinor}_${f.machine}${f.glibcMinor === 17 ? `.manylinux2014_${f.machine}` : ""}`;
    case "musl": return `musllinux_1_2_${f.machine}`;
    case "windows": return "win_amd64.win_arm64";
    case "macos": {
      const [major, minor] = f.major >= 11 ? (f.minor > 0 ? [f.major + 1, 0] : [f.major, 0]) : [f.major, f.minor];
      return `macosx_${major}_${minor}_${f.machine}`;
    }
  }
}

const b64sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("base64url");

/** The METADATA of a wheel: Metadata 2.4, the package README as its description. */
export function wheelMetadata(name: string, version: string): string {
  return [
    "Metadata-Version: 2.4",
    `Name: ${name}`,
    `Version: ${version}`,
    `Summary: ${DESCRIPTION}`,
    `Keywords: ${KEYWORDS.join(",")}`,
    `Project-URL: Homepage, ${DOCS_URL}`,
    `Project-URL: Documentation, ${DOCS_URL}`,
    `Project-URL: Source, ${SOURCE_URL}`,
    `Project-URL: npm, https://www.npmjs.com/package/${NPM_PACKAGE}`,
    `Project-URL: Downloads, ${DOWNLOAD_BASE}/${version}/SHA256SUMS`,
    "License-File: THIRD-PARTY-NOTICES.txt",
    "Classifier: License :: Other/Proprietary License",
    "Classifier: Environment :: Console",
    "Classifier: Operating System :: POSIX :: Linux",
    "Classifier: Operating System :: MacOS",
    "Classifier: Operating System :: Microsoft :: Windows",
    "Requires-Python: >=3.8",
    "Description-Content-Type: text/markdown",
    "",
    packageReadme({ version, pypi: true }),
  ].join("\n");
}

/** The file name and entries of one platform's wheel, RECORD last. */
export function wheelFor(name: string, version: string, platform: string, binary: Buffer, notices: Buffer): { file: string; tag: string; entries: ZipEntry[] } {
  const tag = platformTag(floorOf(platform, binary));
  const dist = `${name.replace(/[-_.]+/g, "_")}-${version}`;
  const info = `${dist}.dist-info`;
  const entries: ZipEntry[] = [
    { path: `${dist}.data/scripts/${platform.startsWith("windows") ? "rightnow.exe" : "rightnow"}`, bytes: binary, mode: 0o755 },
    { path: `${info}/METADATA`, bytes: Buffer.from(wheelMetadata(name, version)), mode: 0o644 },
    { path: `${info}/WHEEL`, bytes: Buffer.from(`Wheel-Version: 1.0\nGenerator: rightnow pypi-pack\nRoot-Is-Purelib: false\n${tag.split(".").map((t) => `Tag: py3-none-${t}\n`).join("")}`), mode: 0o644 },
    { path: `${info}/licenses/THIRD-PARTY-NOTICES.txt`, bytes: notices, mode: 0o644 },
  ];
  const record = entries.map((e) => `${e.path},sha256=${b64sha(e.bytes)},${e.bytes.length}`).concat(`${info}/RECORD,,`).join("\n") + "\n";
  entries.push({ path: `${info}/RECORD`, bytes: Buffer.from(record), mode: 0o644 });
  return { file: `${dist}-py3-none-${tag}.whl`, tag, entries };
}

/** Checks the release in dist, then writes one wheel per platform into dist/pypi. */
export function packWheels(dist: string, installerText: string, version: string = VERSION): { file: string; tag: string; bytes: number }[] {
  const name = PYPI_PACKAGE;
  if (!name) throw new Error("PyPI is not one of the channels (src/core/packages.ts): nothing to pack");
  const release = checkRelease(dist, installerText, version);
  const out = join(dist, "pypi");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const notices = release.read("THIRD-PARTY-NOTICES.txt");
  return Object.keys(TARGETS).map((p) => {
    const w = wheelFor(name, version, p, release.read(binaryName(p)), notices);
    const bytes = zip(w.entries);
    writeFileSync(join(out, w.file), bytes);
    return { file: join(out, w.file), tag: w.tag, bytes: bytes.length };
  });
}

if (import.meta.main) {
  const version = versionArg();
  const dist = process.env.RIGHTNOW_DIST ?? join(root, "dist");
  const wheels = packWheels(dist, readFileSync(join(root, "scripts/install.sh"), "utf8"), version);
  console.log(`rightnow ${version}: the signed release is checked; ${wheels.length} wheels, ${(wheels.reduce((n, w) => n + w.bytes, 0) / 1e6).toFixed(1)} MB in all:`);
  for (const w of wheels) console.log(`  ${(w.bytes / 1e6).toFixed(1).padStart(6)} MB  ${w.tag.padEnd(28)} ${w.file}`);
}
