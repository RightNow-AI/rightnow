// Fake release files for the packing tests: tiny binaries with real ELF, Mach-O and PE headers (each platform's machine,
// C library and minimum OS), and a release folder signed with a key made for the test, with the installer text that pins it.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { RELEASE_KIT_KEYS, RELEASE_WORK_KEYS } from "../scripts/release-check.ts";
import { binaryName, TARGETS } from "../scripts/targets.ts";
import { SSH_SIG_FILE, sshSign } from "../scripts/ssh-signature.ts";
import { firstRelease, RELEASE_FILE, RELEASE_SIG, releaseMessage } from "../src/core/release.ts";

/** An ELF64 file with one PT_INTERP and, when `needs` is not empty, a version-needs section on libc.so.6. */
export function fakeElf(machine: number, interp: string, needs: string[]): Buffer {
  const strs = ["", "libc.so.6", ...needs];
  const at: number[] = [];
  let strtab = Buffer.alloc(0);
  for (const s of strs) { at.push(strtab.length); strtab = Buffer.concat([strtab, Buffer.from(`${s}\0`)]); }
  const interpBytes = Buffer.from(`${interp}\0`);
  const vn = Buffer.alloc(16 + 16 * needs.length);
  vn.writeUInt16LE(1, 0);
  vn.writeUInt16LE(needs.length, 2);
  vn.writeUInt32LE(at[1]!, 4);
  vn.writeUInt32LE(16, 8);
  needs.forEach((_, i) => {
    vn.writeUInt32LE(at[2 + i]!, 16 + 16 * i + 8);
    vn.writeUInt32LE(i === needs.length - 1 ? 0 : 16, 16 + 16 * i + 12);
  });
  const interpAt = 64 + 56;
  const strAt = interpAt + interpBytes.length;
  const vnAt = strAt + strtab.length;
  const shAt = vnAt + vn.length;
  const h = Buffer.alloc(64);
  h.writeUInt32BE(0x7f454c46, 0);
  h[4] = 2;
  h[5] = 1;
  h.writeUInt16LE(machine, 0x12);
  h.writeBigUInt64LE(64n, 0x20);
  h.writeBigUInt64LE(BigInt(shAt), 0x28);
  h.writeUInt16LE(56, 0x36);
  h.writeUInt16LE(1, 0x38);
  h.writeUInt16LE(64, 0x3a);
  h.writeUInt16LE(3, 0x3c);
  const ph = Buffer.alloc(56);
  ph.writeUInt32LE(3, 0);
  ph.writeBigUInt64LE(BigInt(interpAt), 8);
  ph.writeBigUInt64LE(BigInt(interpBytes.length), 32);
  const sh = Buffer.alloc(64 * 3);
  const section = (i: number, type: number, off: number, size: number, link: number, info: number) => {
    sh.writeUInt32LE(type, 64 * i + 4);
    sh.writeBigUInt64LE(BigInt(off), 64 * i + 24);
    sh.writeBigUInt64LE(BigInt(size), 64 * i + 32);
    sh.writeUInt32LE(link, 64 * i + 40);
    sh.writeUInt32LE(info, 64 * i + 44);
  };
  section(1, 3, strAt, strtab.length, 0, 0);
  if (needs.length) section(2, 0x6ffffffe, vnAt, vn.length, 1, 1);
  return Buffer.concat([h, ph, interpBytes, strtab, vn, sh]);
}

/** A 64-bit Mach-O with one LC_BUILD_VERSION for macOS. */
export function fakeMachO(cpu: number, major: number, minor: number): Buffer {
  const b = Buffer.alloc(32 + 24);
  b.writeUInt32LE(0xfeedfacf, 0);
  b.writeUInt32LE(cpu, 4);
  b.writeUInt32LE(2, 12);
  b.writeUInt32LE(1, 16);
  b.writeUInt32LE(24, 20);
  b.writeUInt32LE(0x32, 32);
  b.writeUInt32LE(24, 36);
  b.writeUInt32LE(1, 40);
  b.writeUInt32LE((major << 16) | (minor << 8), 44);
  return b;
}

export function fakePe(machine = 0x8664): Buffer {
  const b = Buffer.alloc(0x48);
  b.write("MZ", 0, "latin1");
  b.writeUInt32LE(0x40, 0x3c);
  b.writeUInt32BE(0x50450000, 0x40);
  b.writeUInt16LE(machine, 0x44);
  return b;
}

export const GLIBC = ["GLIBC_2.2.5", "GLIBC_2.17", "GLIBC_2.3.4"];
export const BINARIES: Record<string, Buffer> = {
  "linux-x64": fakeElf(0x3e, "/lib64/ld-linux-x86-64.so.2", GLIBC),
  "linux-arm64": fakeElf(0xb7, "/lib/ld-linux-aarch64.so.1", ["GLIBC_2.17"]),
  "linux-x64-musl": fakeElf(0x3e, "/lib/ld-musl-x86_64.so.1", []),
  "linux-arm64-musl": fakeElf(0xb7, "/lib/ld-musl-aarch64.so.1", []),
  "darwin-arm64": fakeMachO(0x0100000c, 13, 0),
  "darwin-x64": fakeMachO(0x01000007, 13, 0),
  "windows-x64": fakePe(),
};

// Keep the platform headers and append the same key table that the bundled program carries.
for (const [target, bytes] of Object.entries(BINARIES)) {
  BINARIES[target] = Buffer.concat([bytes, Buffer.from(JSON.stringify({ ...RELEASE_KIT_KEYS, ...RELEASE_WORK_KEYS }))]);
}

/**
 * A signed release of `version` in `dir`: every platform's fake binary, the notices, SHA256SUMS and its signature, and
 * `extra` files (such as the agent guide or the bill of materials) written and listed after them.
 */
export function fakeRelease(dir: string, version: string, extra: Readonly<Record<string, string | Uint8Array>> = {}, pins?: Record<string, string>, announce = false): { installer: string } {
  const key = generateKeyPairSync("ed25519");
  const pem = key.publicKey.export({ type: "spki", format: "pem" }).toString().trimEnd();
  const der = key.publicKey.export({ type: "spki", format: "der" });
  const installer = `RELEASE_KEY_FINGERPRINT="${createHash("sha256").update(der.subarray(der.length - 32)).digest("hex")}"\n\tcat >"$1" <<'RIGHTNOW_RELEASE_KEY'\n${pem}\nRIGHTNOW_RELEASE_KEY\n`;
  const lines = [...Object.keys(TARGETS).map(binaryName), "THIRD-PARTY-NOTICES.txt"].map((f) => {
    const p = Object.keys(TARGETS).find((t) => binaryName(t) === f);
    const b = p ? (pins ? Buffer.from(JSON.stringify(pins)) : BINARIES[p]!) : Buffer.from(`rightnow ${version}: third-party notices\n`);
    writeFileSync(join(dir, f), b);
    return `${createHash("sha256").update(b).digest("hex")}  ${f}`;
  }).concat(Object.entries(extra).map(([f, text]) => {
    writeFileSync(join(dir, f), text);
    return `${createHash("sha256").update(text).digest("hex")}  ${f}`;
  }));
  const sums = Buffer.from(lines.join("\n") + "\n");
  if (announce) {
    const announcement = firstRelease(version);
    writeFileSync(join(dir, RELEASE_FILE), announcement);
    writeFileSync(join(dir, RELEASE_SIG), sign(null, releaseMessage(announcement, sums), key.privateKey));
  }
  writeFileSync(join(dir, "SHA256SUMS"), sums);
  writeFileSync(join(dir, "SHA256SUMS.sig"), sign(null, sums, key.privateKey));
  writeFileSync(join(dir, SSH_SIG_FILE), sshSign(sums, key.privateKey));
  return { installer };
}
