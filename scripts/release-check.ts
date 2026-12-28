/**
 * The check every step that ships a built release runs first (the upload to the download host, npm-pack.ts): dist/
 * holds exactly the files a release has, each matches SHA256SUMS, the notices name this version, and SHA256SUMS.sig
 * verifies with the release key scripts/install.sh pins. The npm packages and the signed download then carry the same, signed bytes.
 * scripts/install.ps1 pins the same key in its own form; pinnedKeyPs1 reads it and the upload refuses when the two differ.
 *
 *   bun run scripts/release-check.ts [--version <x.y.z>]      checks dist/ (or RIGHTNOW_DIST) and prints the result
 */
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../src/core/version.ts";
import { OPENING } from "../src/opening.ts";
import type { OldKey } from "./release-changes.ts";
import { packHit } from "./packed.ts";
import { sshPublicKey } from "./ssh-signature.ts";
import { binaryName, BOM_FILE, GUIDE_FILE, INSTALLER_FILES, PACKED, PACKED_FILES, packedName, ROAD_FILES, TARGETS, TOOL_FILES, versionArg } from "./targets.ts";

/** Signing and publishing check the same pins. Rotate this list and src/kit/keys.ts together. */
export const RELEASE_KIT_KEYS: Readonly<Record<string, string>> = Object.freeze({
  "kit-2026-12-a": "Gy28Gd3HwI5l0f6xcBcIWs/viYh1LnHTQnExS9yYgXc=",
  "kit-2027-01-a": "UWH0MN3IGJQU5HsYX9JRboSCRj0dumN4FA+fe7PbdrQ=",
});

/** Every kit key pin a text holds (`"id": "<32-byte key in base64>"`, quoted or not, as a bundle writes it). */
export function kitKeyPins(text: string): [string, string][] {
  return [...text.matchAll(/["'`]?([A-Za-z0-9._-]{1,32})["'`]?\s*:\s*["'`]([A-Za-z0-9+/]{43}=)["'`]/g)].map((m) => [m[1]!, m[2]!]);
}

/** The keys that sign work for a customer's own computer, from the one line that opens that road. None while it is closed. */
export const RELEASE_WORK_KEYS: Readonly<Record<string, string>> = Object.freeze({ ...OPENING?.keys });

/**
 * Why a binary's keys are not the release's: it holds each release key and each work key of this checkout's one line, and
 * no other pin. older: a release of another version, which may have gone out before that road was open.
 */
export function binaryKitKeyHits(file: string, binary: Uint8Array, release: Readonly<Record<string, string>> = RELEASE_KIT_KEYS, work: Readonly<Record<string, string>> = RELEASE_WORK_KEYS, older = false): string[] {
  const text = Buffer.from(binary.buffer, binary.byteOffset, binary.byteLength).toString("latin1");
  const pins = kitKeyPins(text);
  const hits = Object.entries(release).filter(([id, key]) => !pins.some(([i, k]) => i === id && k === key)).map(([id]) => `${file}: does not hold the release's ${id}`);
  for (const [id, key] of older ? [] : Object.entries(work)) if (!pins.some(([i, k]) => i === id && k === key)) hits.push(`${file}: does not hold the key ${id} that signs work, and this release opens that road`);
  for (const [id, key] of pins) if (release[id] !== key && work[id] !== key) hits.push(`${file}: pins ${id} to a key that is not the release's`);
  if (/\d+\.\d+\.\d+-street\b/.test(text)) hits.push(file + ": a street version cannot ship");
  return hits;
}

function releaseVersion(version: string): void {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Only a numbered release version can ship");
}

/** Only release-check accepts a version other than the checkout's. */
export function checkBuildVersion(): void {
  releaseVersion(VERSION);
  if (versionArg() !== VERSION) throw new Error("This build names another version");
}

const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** The release key an installer text pins, checked against its own fingerprint. */
export function pinnedKey(installerText: string): { key: KeyObject; fingerprint: string } {
  const fingerprint = /^RELEASE_KEY_FINGERPRINT="([0-9a-f]*)"$/m.exec(installerText)?.[1] ?? "";
  const pem = /<<'RIGHTNOW_RELEASE_KEY'\r?\n([\s\S]*?)\r?\nRIGHTNOW_RELEASE_KEY/.exec(installerText)?.[1];
  if (!fingerprint || !pem) throw new Error("scripts/install.sh pins no release key: nothing can be shipped");
  const key = createPublicKey(pem);
  const der = key.export({ type: "spki", format: "der" });
  if (sha(der.subarray(der.length - 32)) !== fingerprint) throw new Error("the key in install.sh does not match its fingerprint");
  // From 2.6.23 install.sh also pins the key in ssh's form; an older copy (the website's, a past release's) does not.
  const ssh = /^RELEASE_KEY_SSH="([^"]*)"$/m.exec(installerText)?.[1];
  if (ssh !== undefined && ssh !== sshPublicKey(key)) throw new Error("the ssh form of the key in install.sh is another key");
  return { key, fingerprint };
}

/** A public key's fingerprint, from its 32 bytes in base64. */
export const fingerprintOf = (key: string): string => sha(Buffer.from(key, "base64"));

/**
 * On the day the release key changes: whether this is the one list the old key is still taken for (OLD_RELEASE_KEY,
 * release-changes.ts). It is signed with that key and it is the very list the commit names, so whoever took the old key
 * can sign another list and it opens nothing.
 */
export function opensWithOld(old: OldKey, sums: Uint8Array, sig: Uint8Array): boolean {
  try {
    const raw = Buffer.from(old.key, "base64");
    if (raw.length !== 32 || sha(sums) !== old.list) return false;
    const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]), format: "der", type: "spki" });
    return verify(null, sums, key, sig.length === 64 ? sig : Buffer.from(Buffer.from(sig).toString("utf8").trim(), "base64"));
  } catch {
    return false;
  }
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
  /** The release's files: binaries first, then the notices, then the agent guide, the bill of materials, the two installers and the packed programs when it lists them. SHA256SUMS lists exactly these. */
  files: string[];
  sums: Map<string, string>;
  sumsBytes: Buffer;
  sig: Buffer;
  fingerprint: string;
  /** A file of dist/, read again and held to SHA256SUMS: bytes that changed since the check are refused. */
  read(file: string): Buffer;
};

export function checkRelease(dist: string, installerText: string, version: string = VERSION): CheckedRelease {
  releaseVersion(version);
  // A source map holds the whole source. It is kept with the release run (scripts/source-map.ts) and never lies beside what ships.
  const maps = readdirSync(dist, { recursive: true }).map(String).filter((f) => /\.map$/i.test(f));
  if (maps.length) throw new Error(`dist/ holds a source map, which never ships: ${maps.join(", ")}`);
  const sumsBytes = readFileSync(join(dist, "SHA256SUMS"));
  const lines = sumsBytes.toString("utf8").trim().split("\n");
  const sums = new Map(lines.map((l) => { const [h, f] = l.split(/ {2}/); return [f!, h!] as const; }));
  // From 2.1.1 a release also lists the agent guide; an older one does not. The release scan reads the guide and holds
  // it to the binaries' own before anything is signed (scan-build.ts), so a listed guide is a scanned one.
  // From 2.6.17 it also lists the bill of materials, which the release scan writes again and compares before signing.
  // From 2.6.26 it lists the two installers, both of them; from 2.6.27 what checks the packages and npm's launcher too.
  // From 2.6.33 it lists what it says of runs on a customer's own computer.
  // The first packed releases listed Linux and Windows together. Either Mac pack requires the full set.
  const macPacks = Object.keys(TARGETS).filter((t) => t.startsWith("darwin-")).map(binaryName).map(packedName);
  const packs = macPacks.some((f) => sums.has(f)) ? PACKED_FILES : PACKED_FILES.filter((f) => !macPacks.includes(f));
  const binaries = Object.keys(TARGETS).map(binaryName);
  const files = [...binaries, "THIRD-PARTY-NOTICES.txt", ...(sums.has(GUIDE_FILE) ? [GUIDE_FILE] : []), ...(sums.has(BOM_FILE) ? [BOM_FILE] : []), ...[INSTALLER_FILES, TOOL_FILES, ROAD_FILES, packs].flatMap((both) => (both.some((f) => sums.has(f)) ? both : []))];
  if (sums.size !== files.length || lines.length !== files.length) throw new Error(`SHA256SUMS has ${lines.length} lines for ${sums.size} names, a release has ${files.length} files`);
  const read = (file: string): Buffer => {
    const want = sums.get(file);
    if (!want) throw new Error(`SHA256SUMS does not list ${file}`);
    const bytes = readFileSync(join(dist, file));
    if (sha(bytes) !== want) throw new Error(`dist/${file} does not match SHA256SUMS`);
    return bytes;
  };
  for (const f of files) {
    const bytes = read(f);
    if (binaries.includes(f)) {
      const hits = binaryKitKeyHits(f, bytes, undefined, undefined, version !== VERSION);
      if (hits.length) throw new Error(hits.join(", "));
    }
  }
  for (const f of PACKED) {
    const hit = sums.has(packedName(f)) ? packHit(packedName(f), read(packedName(f)), read(f)) : null;
    if (hit) throw new Error(`dist/${hit}`);
  }
  if (!read("THIRD-PARTY-NOTICES.txt").toString("utf8").startsWith(`rightnow ${version}: `)) throw new Error(`dist/ is not rightnow ${version}: its notices name another version`);
  const { key, fingerprint } = pinnedKey(installerText);
  // Over SHA256SUMS itself, byte for byte, as every installer reads it: the five lines of src/kit/signed.ts are for a kit and a work item.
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
