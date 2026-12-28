/**
 * Standalone binaries: no Node, Python or Bun needed on the customer's box. Writes, in dist/, rightnow-<target> for each
 * target, THIRD-PARTY-NOTICES.txt (the Bun runtime the binaries carry: scripts/BUN-RUNTIME-NOTICES.txt), agent-guide.md
 * (the agent guide the binaries carry, byte for byte), rightnow-cli.cdx.json (the bill of materials, scripts/sbom.ts) and
 * SHA256SUMS over all of them, the layout scripts/install.sh reads. Signing SHA256SUMS (Ed25519, key held in
 * RightNow's secrets vault) is the release step's, not this script's; nothing here reads a key.
 *
 *   bun run scripts/build.ts                  every target
 *   bun run scripts/build.ts linux-x64        one target
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../src/core/version.ts";
import { WEB_GUIDE } from "../src/agent/text.ts";
import { binaryName, BOM_FILE, COMPILE_FLAGS, GUIDE_FILE, INSTALLER_FILES, PACKED, packedName, placeOf, ROAD_FILES, TARGETS, TOOL_FILES } from "./targets.ts";
import { LEFT_OUT } from "./left-out.ts";
import { bomText, headCommit } from "./sbom.ts";
import { runtimePath, runtimeTable } from "./bun-runtimes.ts";
import { withoutWindow } from "./no-window.ts";
import { pack } from "./packed.ts";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
const asked = process.argv.slice(2);
const names = [...new Set(asked.length ? asked : Object.keys(TARGETS))];
for (const n of names) if (!TARGETS[n]) throw new Error(`unknown target ${n}; one of ${Object.keys(TARGETS).join(", ")}`);

// The notices name the Bun the binaries are built with; another Bun would ship notices that are not its own.
const bunNotices = readFileSync(join(import.meta.dir, "BUN-RUNTIME-NOTICES.txt"), "utf8");
const noticed = /^Bun runtime notices, Bun ([0-9.]+)$/m.exec(bunNotices)?.[1];
if (noticed !== Bun.version) throw new Error(`scripts/BUN-RUNTIME-NOTICES.txt is for Bun ${noticed}, this is Bun ${Bun.version}: fetch the notices for this version first`);
if (runtimeTable().version !== Bun.version) throw new Error(`scripts/bun-runtimes.txt is for Bun ${runtimeTable().version}, this is Bun ${Bun.version}: read the table for this version first`);

if (!asked.length) rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const sums: string[] = [];
const binaries: { file: string; sha256: string }[] = [];
for (const n of names) {
  const file = binaryName(n);
  const out = join(dist, file);
  const p = Bun.spawnSync(
    ["bun", "build", "--compile", ...COMPILE_FLAGS, ...LEFT_OUT, `--target=${TARGETS[n]}`, `--compile-executable-path=${await runtimePath(n)}`, "--outfile", out, join(root, "src/main.ts")],
    { stdout: "inherit", stderr: "inherit" },
  );
  if (p.exitCode !== 0) throw new Error(`build failed for ${n}`);
  if (n.startsWith("windows")) writeFileSync(out, withoutWindow(readFileSync(out)));
  sums.push(`${sha(out)}  ${file}`);
  binaries.push({ file, sha256: sha(out) });
}
const notices = "THIRD-PARTY-NOTICES.txt";
writeFileSync(join(dist, notices), `rightnow ${VERSION}: third-party notices\n\nThe rightnow binary has no runtime dependencies of its own. It is compiled with Bun ${Bun.version}, and it carries the Bun\nruntime, which is under the licenses below.\n\n${bunNotices}`);
sums.push(`${sha(join(dist, notices))}  ${notices}`);
writeFileSync(join(dist, GUIDE_FILE), WEB_GUIDE);
sums.push(`${sha(join(dist, GUIDE_FILE))}  ${GUIDE_FILE}`);
// The bill of materials names every binary built here: a build of one target writes one of one target.
writeFileSync(join(dist, BOM_FILE), bomText({ version: VERSION, commit: headCommit(root), bunVersion: Bun.version, notices: bunNotices, lock: readFileSync(join(root, "bun.lock"), "utf8"), binaries }));
sums.push(`${sha(join(dist, BOM_FILE))}  ${BOM_FILE}`);
for (const f of [...INSTALLER_FILES, ...TOOL_FILES, ...ROAD_FILES]) {
  writeFileSync(join(dist, f), readFileSync(join(import.meta.dir, placeOf(f))));
  sums.push(`${sha(join(dist, f))}  ${f}`);
}
const packed = binaries.map((b) => b.file).filter((f) => PACKED.includes(f));
for (const f of packed) {
  writeFileSync(join(dist, packedName(f)), pack(readFileSync(join(dist, f))));
  sums.push(`${sha(join(dist, packedName(f)))}  ${packedName(f)}`);
}
writeFileSync(join(dist, "SHA256SUMS"), sums.join("\n") + "\n");
console.log(`rightnow ${VERSION}: ${names.length} binaries (${packed.length} packed too), ${notices}, ${GUIDE_FILE}, ${BOM_FILE}, ${[...INSTALLER_FILES, ...TOOL_FILES, ...ROAD_FILES].join(", ")} and SHA256SUMS in dist/`);
