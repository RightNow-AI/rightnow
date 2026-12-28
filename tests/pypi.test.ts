// The PyPI wheels: a ZIP that gives the same bytes every time, platform tags read
// from the binaries' own headers, one wheel per platform from the signed release's bytes with an exact file list, and,
// where Python is on the machine, an offline pip install of this machine's wheel.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { floorOf, packWheels, platformTag, wheelFor, wheelMetadata } from "../scripts/pypi-pack.ts";
import { TARGETS } from "../scripts/targets.ts";
import { DESCRIPTION, KEYWORDS } from "../src/core/packages.ts";
import { unzip, zip } from "../scripts/zip.ts";
import { BINARIES, fakeElf, fakeMachO, fakePe, fakeRelease } from "./release-fakes.ts";

const ROOT = resolve(import.meta.dir, "..");
const dirs: string[] = [];
const scratch = () => {
  mkdirSync(join(ROOT, "tmp"), { recursive: true });
  const d = mkdtempSync(join(ROOT, "tmp", "pypi-"));
  dirs.push(d);
  return d;
};
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });


describe("zip", () => {
  it("reads back what it wrote, modes and names included, and writes the same bytes twice", () => {
    const entries = [
      { path: "a/run", bytes: Buffer.from("#!/bin/sh\necho hi\n"), mode: 0o755 },
      { path: "a/ü.txt", bytes: Buffer.alloc(100_000, 7), mode: 0o644 },
      { path: "empty", bytes: Buffer.alloc(0), mode: 0o644 },
    ];
    const one = zip(entries);
    expect(zip(entries).equals(one)).toBe(true);
    expect(unzip(one).map((e) => [e.path, e.mode, Buffer.from(e.bytes).toString("hex")])).toEqual(entries.map((e) => [e.path, e.mode, e.bytes.toString("hex")]));
  });

  it("refuses a path that leaves the archive, a backslash or a name twice", () => {
    for (const path of ["/abs", "a/../b", "a\\b", ""]) expect(() => zip([{ path, bytes: Buffer.alloc(1), mode: 0o644 }])).toThrow("bad path");
    expect(() => zip([{ path: "x", bytes: Buffer.alloc(1), mode: 0o644 }, { path: "x", bytes: Buffer.alloc(1), mode: 0o644 }])).toThrow("twice");
  });
});

describe("platform tags from the binaries' bytes", () => {
  it("reads every release platform's floor", () => {
    expect(Object.fromEntries(Object.keys(TARGETS).map((p) => [p, platformTag(floorOf(p, BINARIES[p]!))]))).toEqual({
      "linux-x64": "manylinux_2_17_x86_64.manylinux2014_x86_64",
      "linux-arm64": "manylinux_2_17_aarch64.manylinux2014_aarch64",
      "linux-x64-musl": "musllinux_1_2_x86_64",
      "linux-arm64-musl": "musllinux_1_2_aarch64",
      "darwin-arm64": "macosx_13_0_arm64",
      "darwin-x64": "macosx_13_0_x86_64",
      "windows-x64": "win_amd64.win_arm64",
    });
  });

  it("takes the highest GLIBC_2.N the binary needs, and rounds a macOS minor up", () => {
    expect(platformTag(floorOf("linux-x64", fakeElf(0x3e, "/lib64/ld-linux-x86-64.so.2", ["GLIBC_2.17", "GLIBC_2.28", "GLIBC_2.3"])))).toBe("manylinux_2_28_x86_64");
    expect(platformTag(floorOf("darwin-arm64", fakeMachO(0x0100000c, 13, 3)))).toBe("macosx_14_0_arm64");
    expect(platformTag(floorOf("darwin-x64", fakeMachO(0x01000007, 10, 15)))).toBe("macosx_10_15_x86_64");
  });

  it("refuses a binary of another machine or C library, or one whose floor cannot be read", () => {
    expect(() => floorOf("linux-x64", BINARIES["linux-arm64"]!)).toThrow("the ELF is for aarch64");
    expect(() => floorOf("linux-x64", BINARIES["linux-x64-musl"]!)).toThrow("not glibc's");
    expect(() => floorOf("linux-x64-musl", BINARIES["linux-x64"]!)).toThrow("not musl's");
    expect(() => floorOf("linux-x64", fakeElf(0x3e, "/lib64/ld-linux-x86-64.so.2", []))).toThrow("names no GLIBC_2.N");
    expect(() => floorOf("darwin-arm64", BINARIES["darwin-x64"]!)).toThrow("the Mach-O is for x86_64");
    expect(() => floorOf("windows-x64", fakePe(0xaa64))).toThrow("not an x64 PE");
    expect(() => floorOf("windows-x64", BINARIES["linux-x64"]!)).toThrow("not a PE");
    expect(() => floorOf("darwin-x64", Buffer.from("not a binary at all, long enough"))).toThrow("not a 64-bit");
  });
});

describe("one wheel", () => {
  const notices = Buffer.from("rightnow 0.1.4: third-party notices\n");
  const w = wheelFor("rightnow-cli", "0.1.4", "linux-x64", BINARIES["linux-x64"]!, notices);

  it("is named and tagged for its platform, the binary unchanged under .data/scripts, mode 0755", () => {
    expect(w.file).toBe("rightnow_cli-0.1.4-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl");
    expect(w.entries.map((e) => [e.path, e.mode])).toEqual([
      ["rightnow_cli-0.1.4.data/scripts/rightnow", 0o755],
      ["rightnow_cli-0.1.4.dist-info/METADATA", 0o644],
      ["rightnow_cli-0.1.4.dist-info/WHEEL", 0o644],
      ["rightnow_cli-0.1.4.dist-info/licenses/THIRD-PARTY-NOTICES.txt", 0o644],
      ["rightnow_cli-0.1.4.dist-info/RECORD", 0o644],
    ]);
    expect(Buffer.from(w.entries[0]!.bytes).equals(BINARIES["linux-x64"]!)).toBe(true);
    expect(wheelFor("rightnow-cli", "0.1.4", "windows-x64", BINARIES["windows-x64"]!, notices).entries[0]!.path).toBe("rightnow_cli-0.1.4.data/scripts/rightnow.exe");
    // Nothing that runs at install or start: no Python code, no .pth file, no entry points.
    expect(w.entries.some((e) => /\.(pth|py)$|entry_points\.txt$/.test(e.path))).toBe(false);
  });

  it("has a RECORD that holds every other file's sha256 and size, and itself last", () => {
    const record = Buffer.from(w.entries.at(-1)!.bytes).toString("utf8").trimEnd().split("\n");
    const want = w.entries.slice(0, -1).map((e) => `${e.path},sha256=${createHash("sha256").update(e.bytes).digest("base64url")},${e.bytes.length}`);
    expect(record).toEqual([...want, "rightnow_cli-0.1.4.dist-info/RECORD,,"]);
  });

  it("says what it is in WHEEL and METADATA", () => {
    const text = (i: number) => Buffer.from(w.entries[i]!.bytes).toString("utf8");
    expect(text(2)).toBe("Wheel-Version: 1.0\nGenerator: rightnow pypi-pack\nRoot-Is-Purelib: false\nTag: py3-none-manylinux_2_17_x86_64\nTag: py3-none-manylinux2014_x86_64\n");
    const meta = wheelMetadata("rightnow-cli", "0.1.4");
    expect(text(1)).toBe(meta);
    for (const line of ["Metadata-Version: 2.4", "Name: rightnow-cli", "Version: 0.1.4", "License-File: THIRD-PARTY-NOTICES.txt",
      "Classifier: License :: Other/Proprietary License", "Project-URL: Source, https://github.com/RightNow-AI/rightnow",
      "Description-Content-Type: text/markdown", `Summary: ${DESCRIPTION}`, `Keywords: ${KEYWORDS.join(",")}`,
      "Project-URL: Homepage, https://www.rightnowai.co/docs/optimizations/cli",
      "Project-URL: Documentation, https://www.rightnowai.co/docs/optimizations/cli"]) expect(meta.split("\n")).toContain(line);
    expect(meta).toContain("uv tool install rightnow-cli");
  });
});

describe("the release's wheels", () => {
  let installer = "";
  const fakeDist = (version: string): string => {
    const d = scratch();
    ({ installer } = fakeRelease(d, version));
    return d;
  };

  it("writes seven wheels from the signed bytes, the same bytes on a second pack", () => {
    const d = fakeDist("0.1.4");
    const first = packWheels(d, installer, "0.1.4");
    expect(first.map((w) => w.tag)).toEqual(Object.keys(TARGETS).map((p) => platformTag(floorOf(p, BINARIES[p]!))));
    const bytes = first.map((w) => readFileSync(w.file));
    packWheels(d, installer, "0.1.4");
    expect(first.map((w) => readFileSync(w.file).equals(bytes[first.indexOf(w)]!))).toEqual(first.map(() => true));
    for (const w of first) {
      const entries = unzip(readFileSync(w.file));
      const p = Object.keys(TARGETS).find((t) => w.file.includes(platformTag(floorOf(t, BINARIES[t]!))))!;
      expect(Buffer.from(entries[0]!.bytes).equals(BINARIES[p]!)).toBe(true);
    }
  });

  it("refuses a release whose bytes are not signed, or of another version", () => {
    const d = fakeDist("0.1.4");
    writeFileSync(join(d, "rightnow-linux-x64"), "changed");
    expect(() => packWheels(d, installer, "0.1.4")).toThrow("does not match SHA256SUMS");
    expect(() => packWheels(fakeDist("0.1.4"), installer, "0.1.5")).toThrow("another version");
  });

  // Where Python is on the machine: Python's own zip check, then an offline pip install of this machine's wheel into a
  // fresh venv, which must put the binary's exact bytes on the venv's script path.
  const python = ["python3", "python"].find((p) => spawnSync(p, ["-I", "-c", "import venv, zipfile"], { encoding: "utf8" }).status === 0);
  const here = process.platform === "win32" ? "windows-x64" : process.platform === "linux" ? (process.arch === "arm64" ? "linux-arm64" : "linux-x64") : null;
  it("installs offline with pip into a venv, where Python is", () => {
    if (!python || !here) return console.log(`no python with venv or no wheel for ${process.platform}: the pip install is not run here`);
    const d = fakeDist("0.1.4");
    const wheel = packWheels(d, installer, "0.1.4").find((w) => w.tag === platformTag(floorOf(here, BINARIES[here]!)))!;
    expect(spawnSync(python, ["-I", "-m", "zipfile", "-t", wheel.file], { encoding: "utf8" }).status).toBe(0);
    const venv = join(d, "venv");
    if (spawnSync(python, ["-I", "-m", "venv", venv], { encoding: "utf8" }).status !== 0) return console.log("venv could not be made here (no ensurepip): the pip install is not run");
    const bin = join(venv, process.platform === "win32" ? "Scripts" : "bin");
    const vpy = join(bin, process.platform === "win32" ? "python.exe" : "python");
    const r = spawnSync(vpy, ["-I", "-m", "pip", "install", "--no-index", "--disable-pip-version-check", "-q", wheel.file], { encoding: "utf8" });
    expect([r.status, r.stderr]).toEqual([0, ""]);
    const installed = join(bin, here.startsWith("windows") ? "rightnow.exe" : "rightnow");
    expect(existsSync(installed)).toBe(true);
    expect(readFileSync(installed).equals(BINARIES[here]!)).toBe(true);
    if (process.platform !== "win32") expect(statSync(installed).mode & 0o111).toBe(0o111);
    expect(readdirSync(bin).filter((f) => f.startsWith("rightnow"))).toHaveLength(1);
  }, 120_000);
});
