/**
 * The check every step that ships a built release runs first (the upload to the download host, npm-pack.ts): dist/
 * holds exactly the files a release has, each matches SHA256SUMS, the notices name this version, and SHA256SUMS.sig
 * verifies with the release key scripts/install.sh pins. The npm packages and the signed download then carry the same, signed bytes.
 * scripts/install.ps1 pins the same key in its own form; pinnedKeyPs1 reads it and the upload refuses when the two differ.
 *
 *   bun run scripts/release-check.ts [--version <x.y.z>]      checks dist/ (or RIGHTNOW_DIST) and prints the result
 */
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../src/core/version.ts";
import { binaryName, GUIDE_FILE, TARGETS, versionArg } from "./targets.ts";

const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** The release key an installer text pins, checked against its own fingerprint. */
export function pinnedKey(installerText: string): { key: KeyObject; fingerprint: string } {
  const fingerprint = /^RELEASE_KEY_FINGERPRINT="([0-9a-f]*)"$/m.exec(installerText)?.[1] ?? "";
  const pem = /<<'RIGHTNOW_RELEASE_KEY'\r?\n([\s\S]*?)\r?\nRIGHTNOW_RELEASE_KEY/.exec(installerText)?.[1];
  if (!fingerprint || !pem) throw new Error("scripts/install.sh pins no release key: nothing can be shipped");
  const key = createPublicKey(pem);
  const der = key.export({ type: "spki", format: "der" });
  if (sha(der.subarray(der.length - 32)) !== fingerprint) throw new Error("the key in install.sh does not match its fingerprint");
  return { key, fingerprint };
}

/** The release key scripts/install.ps1 pins (base64 SPKI and fingerprint), checked against its own fingerprint. */
export function pinnedKeyPs1(installerText: string): { key: KeyObject; fingerprint: string } {
  const spki = /^\s*\$RELEASE_KEY_SPKI = '([A-Za-z0-9+/=]+)'\r?$/m.exec(installerText)?.[1];
  const fingerprint = /^\s*\$RELEASE_KEY_FINGERPRINT = '([0-9a-f]{64})'\r?$/m.exec(installerText)?.[1] ?? "";
  if (!spki || !fingerprint) throw new Error("scripts/install.ps1 pins no release key: nothing can be shipped");
  const key = createPublicKey({ key: Buffer.from(spki, "base64"), format: "der", type: "spki" });
  if (key.asymmetricKeyType !== "ed25519") throw new Error("the key in install.ps1 is not Ed25519");
  const der = key.export({ type: "spki", format: "der" });
  if (sha(der.subarray(der.length - 32)) !== fingerprint) throw new Error("the key in install.ps1 does not match its fingerprint");
  return { key, fingerprint };
}

export type CheckedRelease = {
  /** The release's files: binaries first, then the notices, then the agent guide when it lists one. SHA256SUMS lists exactly these. */
  files: string[];
  sums: Map<string, string>;
  sumsBytes: Buffer;
  sig: Buffer;
  fingerprint: string;
  /** A file of dist/, read again and held to SHA256SUMS: bytes that changed since the check are refused. */
  read(file: string): Buffer;
};

export function checkRelease(dist: string, installerText: string, version: string = VERSION): CheckedRelease {
  const sumsBytes = readFileSync(join(dist, "SHA256SUMS"));
  const lines = sumsBytes.toString("utf8").trim().split("\n");
  const sums = new Map(lines.map((l) => { const [h, f] = l.split(/ {2}/); return [f!, h!] as const; }));
  // From 2.1.1 a release also lists the agent guide; an older one does not. The release scan reads the guide and holds
  // it to the binaries' own before anything is signed (scan-build.ts), so a listed guide is a scanned one.
  const files = [...Object.keys(TARGETS).map(binaryName), "THIRD-PARTY-NOTICES.txt", ...(sums.has(GUIDE_FILE) ? [GUIDE_FILE] : [])];
  if (sums.size !== files.length || lines.length !== files.length) throw new Error(`SHA256SUMS has ${lines.length} lines for ${sums.size} names, a release has ${files.length} files`);
  const read = (file: string): Buffer => {
    const want = sums.get(file);
    if (!want) throw new Error(`SHA256SUMS does not list ${file}`);
    const bytes = readFileSync(join(dist, file));
    if (sha(bytes) !== want) throw new Error(`dist/${file} does not match SHA256SUMS`);
    return bytes;
  };
  for (const f of files) read(f);
  if (!read("THIRD-PARTY-NOTICES.txt").toString("utf8").startsWith(`rightnow ${version}: `)) throw new Error(`dist/ is not rightnow ${version}: its notices name another version`);
  const { key, fingerprint } = pinnedKey(installerText);
  const sig = readFileSync(join(dist, "SHA256SUMS.sig"));
  if (!verify(null, sumsBytes, key, sig.length === 64 ? sig : Buffer.from(sig.toString("utf8").trim(), "base64"))) throw new Error("SHA256SUMS.sig does not verify with the pinned key");
  return { files, sums, sumsBytes, sig, fingerprint, read };
}

if (import.meta.main) {
  const version = versionArg();
  const dist = process.env.RIGHTNOW_DIST ?? join(import.meta.dir, "..", "dist");
  const { files, fingerprint } = checkRelease(dist, readFileSync(join(import.meta.dir, "install.sh"), "utf8"), version);
  console.log(`rightnow ${version}: ${files.length} files in ${dist} match SHA256SUMS, signed by release key ${fingerprint}`);
}
