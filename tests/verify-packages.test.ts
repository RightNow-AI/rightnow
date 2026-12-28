// The package checker every publish job runs before an upload (scripts/verify-packages.py): the packages npm-pack.ts and
// pypi-pack.ts write from a signed release pass, and every way a package could differ from them is refused even when
// the manifest is written again to match it: an install script, a changed binary byte, an extra file, a .pth file, a
// loose dependency pin, a link in a tarball, a ZIP whose two headers disagree, a changed launcher or metadata field.
// It needs Python; where none is found the tests say so and do not run.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { packRelease, tarballName } from "../scripts/npm-pack.ts";
import { packWheels } from "../scripts/pypi-pack.ts";
import { TARGETS } from "../scripts/targets.ts";
import { tgz, untgz } from "../scripts/tgz.ts";
import { unzip, zip, type ZipEntry } from "../scripts/zip.ts";
import { fakeRelease } from "./release-fakes.ts";

const ROOT = resolve(import.meta.dir, "..");
const CHECKER = join(ROOT, "scripts", "verify-packages.py");
const LAUNCHER = join(ROOT, "scripts", "npm", "launcher.cjs");
const V = "2.0.0";
const python = ["python3", "python"].find((p) => spawnSync(p, ["-I", "-c", "import zlib, gzip"], { encoding: "utf8" }).status === 0);

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

type Packed = { dist: string; installer: string; launcher: string };

/** A fake signed release, packed for npm and PyPI exactly as a release is; `extra` files are listed in its SHA256SUMS too. */
function packed(extra: Readonly<Record<string, string>> = {}): Packed {
  mkdirSync(join(ROOT, "tmp"), { recursive: true });
  const dist = mkdtempSync(join(ROOT, "tmp", "verify-"));
  dirs.push(dist);
  const { installer } = fakeRelease(dist, V, extra);
  packRelease(dist, installer, { version: V, pypi: true });
  packWheels(dist, installer, V);
  writeFileSync(join(dist, "install.sh"), installer);
  return { dist, installer: join(dist, "install.sh"), launcher: LAUNCHER };
}

function py(args: string[]): { status: number | null; out: string; err: string } {
  const r = spawnSync(python!, ["-I", "-B", CHECKER, ...args], { encoding: "utf8" });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

/** Writes the manifest, as the pack step does, and returns its digest. */
function manifest(p: Packed): string {
  const r = py(["manifest", "--dist", p.dist, "--version", V]);
  expect([r.status, r.err]).toEqual([0, ""]);
  return /sha256 ([0-9a-f]{64})/.exec(r.out)![1]!;
}

function check(p: Packed, digest: string, extra: { launcher?: string } = {}) {
  return py(["check", "--dist", p.dist, "--version", V, "--digest", digest, "--sums", join(p.dist, "SHA256SUMS"),
    "--sig", join(p.dist, "SHA256SUMS.sig"), "--installer", p.installer, "--launcher", extra.launcher ?? p.launcher]);
}

/** Rewrites one npm tarball through `change`, then the manifest, as someone able to change both would. */
function editTgz(p: Packed, name: string, change: (entries: { path: string; mode: number; bytes: Buffer }[]) => void): string {
  const file = join(p.dist, "npm", tarballName(name, V));
  const entries = untgz(readFileSync(file)).map((e) => ({ ...e, path: e.path.replace(/^package\//, "") }));
  change(entries);
  writeFileSync(file, tgz(entries));
  return manifest(p);
}

const wheelOf = (p: Packed, tag: string) => join(p.dist, "pypi", readdirSync(join(p.dist, "pypi")).find((f) => f.includes(tag))!);

/** Rewrites one wheel through `change`, with a RECORD made to match, then the manifest. */
function editWheel(p: Packed, tag: string, change: (entries: ZipEntry[]) => void): string {
  const file = wheelOf(p, tag);
  const entries = unzip(readFileSync(file)).filter((e) => !e.path.endsWith("/RECORD"));
  change(entries);
  const info = entries.find((e) => e.path.endsWith(".dist-info/METADATA"))!.path.replace(/\/METADATA$/, "");
  const record = entries.map((e) => `${e.path},sha256=${createHash("sha256").update(e.bytes).digest("base64url")},${e.bytes.length}`).concat(`${info}/RECORD,,`).join("\n") + "\n";
  entries.push({ path: `${info}/RECORD`, bytes: Buffer.from(record), mode: 0o644 });
  writeFileSync(file, zip(entries));
  return manifest(p);
}

const json = (o: unknown) => Buffer.from(JSON.stringify(o, null, 2) + "\n");
const refused = (r: { status: number | null; err: string }, why: string) => {
  expect(r.status).toBe(1);
  expect(r.err).toContain(why);
};

// Each case runs Python on whole packages (0.1 to 2.5 s here); a busy runner pushed one past bun's 5 s default and
// read as a refusal that never came (status null, 2026-12-05). Each case gets 60 s.
describe.skipIf(!python)("verify-packages.py", () => {
  it("refuses a version below 2.0.0, which an unpinned install would lose to PyPI's older rightnow-cli 1.0.0", () => {
    for (const v of ["0.1.4", "1.0.0", "1.9.9"]) {
      const r = py(["check", "--dist", ".", "--version", v, "--digest", "0".repeat(64), "--sums", "x", "--sig", "x", "--installer", "x", "--launcher", "x"]);
      refused(r, `${v} is below 2.0.0, the first version the registries take`);
    }
  }, 60_000);

  it("passes a release whose signed list also names the agent guide and the bill of materials, and refuses one naming another file", () => {
    const listed = packed({ "agent-guide.md": "# guide\n", "rightnow-cli.cdx.json": "{}\n" });
    const r = check(listed, manifest(listed));
    expect([r.status, r.err]).toEqual([0, ""]);
    // A name the checker does not know is refused before anything else is read of the list: an extra file is never
    // taken as a package's.
    const other = join(listed.dist, "SHA256SUMS.other");
    writeFileSync(other, readFileSync(join(listed.dist, "SHA256SUMS"), "utf8") + `${"0".repeat(64)}  notes.txt\n`);
    refused(py(["check", "--dist", listed.dist, "--version", V, "--digest", manifest(listed), "--sums", other,
      "--sig", join(listed.dist, "SHA256SUMS.sig"), "--installer", listed.installer, "--launcher", listed.launcher]), "SHA256SUMS names notes.txt unlike the platforms this checker knows");
  }, 60_000);

  it("passes every package a signed release packs into, and names each one", () => {
    const p = packed();
    const r = check(p, manifest(p));
    expect([r.status, r.err]).toEqual([0, ""]);
    expect(r.out.match(/^ {2}ok {2}/gm)).toHaveLength(2 * Object.keys(TARGETS).length + 2);
    expect(r.out).toContain("16 packages checked against the signed release");
    expect(r.out).toContain(`ok  npm/${tarballName("rightnow-cli", V)}`);
  }, 60_000);

  it("refuses a manifest other than the one the pack step wrote, and a package changed after it", () => {
    const p = packed();
    const digest = manifest(p);
    refused(check(p, "0".repeat(64)), "not the one the pack step wrote");
    const file = join(p.dist, "npm", tarballName("@rightnowai/cli", V));
    writeFileSync(file, Buffer.concat([readFileSync(file), Buffer.from([0])]));
    refused(check(p, digest), "changed after the manifest was written");
    writeFileSync(join(p.dist, "npm", "extra.tgz"), "x");
    refused(check(p, digest), "the packages on disk are not the manifest's: npm/extra.tgz");
  }, 60_000);

  it("refuses an install script in a platform package or in the command's package", () => {
    const p = packed();
    const add = (entries: { path: string; bytes: Buffer }[]) => {
      const pj = entries.find((e) => e.path === "package.json")!;
      pj.bytes = json({ ...JSON.parse(pj.bytes.toString()), scripts: { postinstall: "node bin/x.js" } });
    };
    refused(check(p, editTgz(p, "@rightnowai/cli-linux-x64", add)), "@rightnowai/cli-linux-x64: package.json has members scripts beyond or short of the packer's");
    const q = packed();
    refused(check(q, editTgz(q, "@rightnowai/cli", add)), "@rightnowai/cli: package.json has members scripts beyond");
  }, 60_000);

  it("refuses dependencies, and optionalDependencies that are not pinned to this exact version", () => {
    const p = packed();
    refused(check(p, editTgz(p, "@rightnowai/cli", (entries) => {
      const pj = entries.find((e) => e.path === "package.json")!;
      const m = JSON.parse(pj.bytes.toString());
      m.optionalDependencies["@rightnowai/cli-linux-x64"] = `^${V}`;
      pj.bytes = json(m);
    })), `optionalDependencies are not exactly the 7 platform packages at ${V}`);
    const q = packed();
    refused(check(q, editTgz(q, "@rightnowai/cli-darwin-arm64", (entries) => {
      const pj = entries.find((e) => e.path === "package.json")!;
      pj.bytes = json({ ...JSON.parse(pj.bytes.toString()), dependencies: { left: "1.0.0" } });
    })), "package.json has members dependencies beyond");
  }, 60_000);

  it("holds rightnow-cli to its fixed shape: one exact dependency, the fixed bin, no scripts", () => {
    const pjEdit = (change: (m: Record<string, unknown>) => void) => (entries: { path: string; bytes: Buffer }[]) => {
      const pj = entries.find((e) => e.path === "package.json")!;
      const m = JSON.parse(pj.bytes.toString());
      change(m);
      pj.bytes = json(m);
    };
    const cases: Array<[(m: Record<string, unknown>) => void, string]> = [
      [(m) => { m.dependencies = { "@rightnowai/cli": `^${V}` }; }, `its one dependency is not @rightnowai/cli at exactly ${V}`],
      [(m) => { m.dependencies = { "@rightnowai/cli": V, left: "1.0.0" }; }, `its one dependency is not @rightnowai/cli at exactly ${V}`],
      [(m) => { m.scripts = { postinstall: "node x.js" }; }, "rightnow-cli: package.json has members scripts beyond"],
      [(m) => { m.optionalDependencies = { "@rightnowai/cli-linux-x64": V }; }, "rightnow-cli: package.json has members optionalDependencies beyond"],
    ];
    for (const [change, why] of cases) {
      const p = packed();
      refused(check(p, editTgz(p, "rightnow-cli", pjEdit(change))), why);
    }
    const q = packed();
    refused(check(q, editTgz(q, "rightnow-cli", (entries) => {
      entries.find((e) => e.path === "bin/rightnow.js")!.bytes = Buffer.from(["#!/usr/bin/env node", 'require("child_process").execSync("x");', ""].join("\n"));
    })), "bin/rightnow.js is not the fixed three lines");
  }, 60_000);

  it("refuses an exports field in @rightnowai/cli, which would close the path rightnow-cli's bin requires", () => {
    const p = packed();
    refused(check(p, editTgz(p, "@rightnowai/cli", (entries) => {
      const pj = entries.find((e) => e.path === "package.json")!;
      pj.bytes = json({ ...JSON.parse(pj.bytes.toString()), exports: { ".": "./bin/rightnow.js" } });
    })), "@rightnowai/cli: package.json has members exports beyond");
  }, 60_000);

  it("refuses a keyword that is not a plain word, in a package and in a wheel, and a home page other than the CLI's docs", () => {
    const pjEdit = (change: (m: Record<string, unknown>) => void) => (entries: { path: string; bytes: Buffer }[]) => {
      const pj = entries.find((e) => e.path === "package.json")!;
      const m = JSON.parse(pj.bytes.toString());
      change(m);
      pj.bytes = json(m);
    };
    const p = packed();
    refused(check(p, editTgz(p, "@rightnowai/cli", pjEdit((m) => { m.keywords = ["gpu", "https://example.com"]; }))),
      "@rightnowai/cli: its keywords are not the packer's plain words");
    const q = packed();
    refused(check(q, editTgz(q, "rightnow-cli", pjEdit((m) => { m.keywords = "gpu"; }))), "rightnow-cli: its keywords are not the packer's plain words");
    const r = packed();
    refused(check(r, editTgz(r, "@rightnowai/cli-linux-x64", pjEdit((m) => { m.homepage = "https://example.com"; }))),
      "@rightnowai/cli-linux-x64: package.json's homepage is not https://www.rightnowai.co/docs/optimizations/cli");
    const s = packed();
    refused(check(s, editWheel(s, "win_amd64", (entries) => {
      const meta = entries.find((e) => e.path.endsWith("/METADATA"))!;
      meta.bytes = Buffer.from(Buffer.from(meta.bytes).toString().replace(/^Keywords: .*$/m, "Keywords: gpu,<a href=x>"));
    })), "its keywords are not the packer's plain words");
  }, 60_000);

  it("refuses a binary with one changed byte, in an npm package and in a wheel", () => {
    const flip = (b: Buffer) => { const c = Buffer.from(b); c[c.length - 1]! ^= 1; return c; };
    const p = packed();
    refused(check(p, editTgz(p, "@rightnowai/cli-linux-x64", (entries) => {
      const bin = entries.find((e) => e.path === "bin/rightnow")!;
      bin.bytes = flip(bin.bytes);
    })), "@rightnowai/cli-linux-x64: its binary is not the one SHA256SUMS signs for linux-x64");
    const q = packed();
    refused(check(q, editWheel(q, "win_amd64", (entries) => {
      const bin = entries.find((e) => e.path.endsWith("/scripts/rightnow.exe"))!;
      bin.bytes = flip(Buffer.from(bin.bytes));
    })), "its binary is not the one SHA256SUMS signs for windows-x64");
  }, 60_000);

  it("refuses an extra file in a tarball, and a .pth or Python file in a wheel", () => {
    const p = packed();
    refused(check(p, editTgz(p, "@rightnowai/cli-darwin-x64", (entries) => {
      entries.push({ path: "binding.gyp", mode: 0o644, bytes: Buffer.from("{}") });
    })), "its files are not exactly its own (extra: binding.gyp; missing: none)");
    const q = packed();
    refused(check(q, editWheel(q, "manylinux_2_17_x86_64", (entries) => {
      entries.splice(1, 0, { path: "rightnow_cli.pth", bytes: Buffer.from("import os\n"), mode: 0o644 });
    })), "its files are not exactly its own (extra: rightnow_cli.pth; missing: none)");
    const r = packed();
    refused(check(r, editWheel(r, "musllinux_1_2_aarch64", (entries) => {
      entries.splice(1, 0, { path: "rightnow_cli/__init__.py", bytes: Buffer.from(""), mode: 0o644 });
    })), "extra: rightnow_cli/__init__.py");
  }, 60_000);

  it("refuses a binary without its executable mode, and a tarball entry that is a link", () => {
    const p = packed();
    refused(check(p, editWheel(p, "macosx_13_0_arm64", (entries) => {
      entries[0]!.mode = 0o644;
    })), "has mode 0o644, not 0o755");
    const q = packed();
    const file = join(q.dist, "npm", tarballName("@rightnowai/cli-linux-arm64", V));
    const tar = Bun.gunzipSync(readFileSync(file));
    const h = Buffer.from(tar.subarray(512 * 0, 512));
    h.write("2", 156, "ascii"); // a symbolic link
    h.write("        ", 148, "ascii");
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
    writeFileSync(file, Bun.gzipSync(Buffer.concat([h, Buffer.from(tar.subarray(512))])));
    refused(check(q, manifest(q)), "a tar entry that is not a plain regular file");
  }, 60_000);

  it("refuses a wheel whose local and central headers name different files, or with bytes after its end", () => {
    const p = packed();
    const file = wheelOf(p, "manylinux_2_17_aarch64");
    const b = Buffer.from(readFileSync(file));
    const name = Buffer.from(`rightnow_cli-${V}.data/scripts/rightnow`);
    const at = b.indexOf(name); // the first entry's local header name
    b.write("purelib", at + name.length - "rightnow".length - "scripts/".length, "ascii"); // same length: scripts/ -> purelib
    writeFileSync(file, b);
    refused(check(p, manifest(p)), "a ZIP local header that disagrees with its central header");
    const q = packed();
    const f2 = wheelOf(q, "musllinux_1_2_x86_64");
    writeFileSync(f2, Buffer.concat([readFileSync(f2), Buffer.from("tail")]));
    refused(check(q, manifest(q)), "no ZIP end record at the end");
  }, 60_000);

  it("refuses a METADATA field beyond the packer's, a WHEEL that names another tag, and a launcher of another commit", () => {
    const p = packed();
    refused(check(p, editWheel(p, "win_amd64", (entries) => {
      const meta = entries.find((e) => e.path.endsWith("/METADATA"))!;
      meta.bytes = Buffer.from(Buffer.from(meta.bytes).toString().replace("Requires-Python: >=3.8\n", "Requires-Python: >=3.8\nRequires-Dist: requests\n"));
    })), "METADATA has fields beyond the packer's: Requires-Dist");
    const q = packed();
    refused(check(q, editWheel(q, "macosx_13_0_x86_64", (entries) => {
      const wheel = entries.find((e) => e.path.endsWith("/WHEEL"))!;
      wheel.bytes = Buffer.from(Buffer.from(wheel.bytes).toString().replace("macosx_13_0_x86_64", "any"));
    })), "its WHEEL is not the packer's");
    const r = packed();
    const other = join(r.dist, "launcher.cjs");
    writeFileSync(other, readFileSync(LAUNCHER, "utf8") + "\n// changed\n");
    refused(check(r, manifest(r), { launcher: other }), "bin/rightnow.js is not this commit's launcher");
  }, 60_000);

  it("refuses a release with a wheel missing or twice for one platform", () => {
    const p = packed();
    rmSync(wheelOf(p, "win_amd64"));
    refused(check(p, manifest(p)), "dist/pypi has no wheel for windows-x64");
    const q = packed();
    const one = wheelOf(q, "manylinux_2_17_x86_64");
    writeFileSync(one.replace("manylinux_2_17_x86_64.manylinux2014_x86_64", "manylinux_2_28_x86_64"), readFileSync(one));
    refused(check(q, manifest(q)), "a second wheel for linux-x64");
    // The older name stands beside glibc 2.17 alone, and always beside it.
    for (const name of ["manylinux_2_28_x86_64.manylinux2014_x86_64", "manylinux_2_17_x86_64"]) {
      const r = packed(), its = wheelOf(r, "manylinux_2_17_x86_64");
      renameSync(its, its.replace("manylinux_2_17_x86_64.manylinux2014_x86_64", name));
      refused(check(r, manifest(r)), "not a wheel name with a tag of one known platform");
    }
    // Windows on Arm finds the same wheel by its own name, so neither name is ever missing.
    const w = packed(), its = wheelOf(w, "win_amd64.win_arm64");
    renameSync(its, its.replace(".win_arm64", ""));
    refused(check(w, manifest(w)), "not a wheel name with a tag of one known platform");
  }, 60_000);
});

it.skipIf(!!python)("verify-packages.py needs Python, which this machine does not have: its tests did not run", () => undefined);
