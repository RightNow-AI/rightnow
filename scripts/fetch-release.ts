/**
 * Downloads this version's published release files (every binary, THIRD-PARTY-NOTICES.txt, SHA256SUMS,
 * SHA256SUMS.sig, and agent-guide.md when SHA256SUMS lists it) from releases.rightnowai.co into dist/ (or RIGHTNOW_DIST), for a step that packs what was already
 * signed and published, such as the public repository's registries.yml:
 *
 *   bun run scripts/fetch-release.ts [--version <x.y.z>]      (default: this checkout's version)
 *
 * It trusts nothing it downloads: npm-pack.ts runs the release check next (scripts/release-check.ts), which holds every
 * file to SHA256SUMS and SHA256SUMS.sig to the release key scripts/install.sh pins. Nothing here reads a key or sends
 * anything but the GET requests.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { binaryName, BOM_FILE, DOWNLOAD_BASE, GUIDE_FILE, INSTALLER_FILES, PACKED_FILES, ROAD_FILES, TARGETS, TOOL_FILES, versionArg } from "./targets.ts";

export const RELEASE_FILES: readonly string[] = [...Object.keys(TARGETS).map(binaryName), "THIRD-PARTY-NOTICES.txt", "SHA256SUMS", "SHA256SUMS.sig"];

/** Whether a SHA256SUMS lists `file`: the agent guide (a release from 2.1.1 does), the bill of materials (from 2.6.17), an installer (from 2.6.26). */
export function lists(sums: string, file: string): boolean {
  return sums.split("\n").some((l) => /^[0-9a-f]{64} {2}(\S+)\r?$/.exec(l)?.[1] === file);
}

/** Whether a SHA256SUMS lists the agent guide (a release from 2.1.1 does). */
export const listsGuide = (sums: string): boolean => lists(sums, GUIDE_FILE);

export async function fetchRelease(dist: string, version: string, base = `${DOWNLOAD_BASE}/${version}`): Promise<string[]> {
  mkdirSync(dist, { recursive: true });
  const written: string[] = [];
  const get = async (file: string): Promise<void> => {
    const res = await fetch(`${base}/${file}`, { redirect: "error" });
    if (!res.ok) throw new Error(`${base}/${file} answered ${res.status}: is rightnow ${version} published?`);
    const path = join(dist, file);
    writeFileSync(path, new Uint8Array(await res.arrayBuffer()));
    written.push(path);
  };
  for (const file of RELEASE_FILES) await get(file);
  // The release check holds every listed file to SHA256SUMS, so a listed guide is fetched too.
  const sums = readFileSync(join(dist, "SHA256SUMS"), "utf8");
  if (listsGuide(sums)) await get(GUIDE_FILE);
  for (const f of [BOM_FILE, ...INSTALLER_FILES, ...TOOL_FILES, ...ROAD_FILES, ...PACKED_FILES]) if (lists(sums, f)) await get(f);
  return written;
}

if (import.meta.main) {
  const dist = process.env.RIGHTNOW_DIST ?? join(import.meta.dir, "..", "dist");
  const version = versionArg();
  const written = await fetchRelease(dist, version);
  console.log(`rightnow ${version}: ${written.length} release files in ${dist}. Nothing is trusted yet: the pack steps check the signature.`);
}
