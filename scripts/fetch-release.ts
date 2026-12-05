/**
 * Downloads this version's published release files (every binary, THIRD-PARTY-NOTICES.txt, SHA256SUMS and
 * SHA256SUMS.sig) from releases.rightnowai.co into dist/ (or RIGHTNOW_DIST), for a step that packs what was already
 * signed and published, such as the public repository's registries.yml:
 *
 *   bun run scripts/fetch-release.ts [--version <x.y.z>]      (default: this checkout's version)
 *
 * It trusts nothing it downloads: npm-pack.ts runs the release check next (scripts/release-check.ts), which holds every
 * file to SHA256SUMS and SHA256SUMS.sig to the release key scripts/install.sh pins. Nothing here reads a key or sends
 * anything but the GET requests.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { binaryName, DOWNLOAD_BASE, TARGETS, versionArg } from "./targets.ts";

export const RELEASE_FILES: readonly string[] = [...Object.keys(TARGETS).map(binaryName), "THIRD-PARTY-NOTICES.txt", "SHA256SUMS", "SHA256SUMS.sig"];

export async function fetchRelease(dist: string, version: string, base = `${DOWNLOAD_BASE}/${version}`): Promise<string[]> {
  mkdirSync(dist, { recursive: true });
  const written: string[] = [];
  for (const file of RELEASE_FILES) {
    const res = await fetch(`${base}/${file}`, { redirect: "error" });
    if (!res.ok) throw new Error(`${base}/${file} answered ${res.status}: is rightnow ${version} published?`);
    const path = join(dist, file);
    writeFileSync(path, new Uint8Array(await res.arrayBuffer()));
    written.push(path);
  }
  return written;
}

if (import.meta.main) {
  const dist = process.env.RIGHTNOW_DIST ?? join(import.meta.dir, "..", "dist");
  const version = versionArg();
  const written = await fetchRelease(dist, version);
  console.log(`rightnow ${version}: ${written.length} release files in ${dist}. Nothing is trusted yet: the pack steps check the signature.`);
}
