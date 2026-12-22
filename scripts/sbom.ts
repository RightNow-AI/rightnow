/**
 * The bill of materials a release ships beside its notices (CLI-7): one CycloneDX 1.6 JSON file, BOM_FILE, listed in
 * the signed SHA256SUMS like every other release file. An enterprise's security team asks for it first.
 *
 * What it says, all of it read from files the release already holds, so nothing in it is typed by hand:
 *   - the CLI itself (rightnow-cli at the release's version, and the commit it was built from, so the signed list leads to
 *     that commit and no tag has to be believed: release-changes.ts), and each binary of the release with its SHA-256;
 *   - the Bun runtime every binary carries, at the version it was built with (the binaries' one runtime dependency);
 *   - what that runtime links statically and embeds, as its own pinned notices name them
 *     (scripts/BUN-RUNTIME-NOTICES.txt): JavaScriptCore, the linked libraries and the polyfills, each with its license
 *     as the notices state it (an SPDX id where the notices name one exactly, else the notices' own words);
 *   - the build's tools from bun.lock, marked `excluded`: they build the binaries and are not in them.
 * No timestamp and no random serial number: the same release always writes the same bytes, so the release scan can
 * write it again and compare (scan-build.ts).
 */
import { BOM_FILE } from "./targets.ts";

export { BOM_FILE };

/** A license as the notices state it: an SPDX id when the words name exactly one, else the words themselves. */
type License = { license: { id: string } } | { license: { name: string; url?: string } };

/** The notices' license words that name exactly one SPDX license. Any other words stay as written. */
const SPDX: Readonly<Record<string, string>> = {
  "MIT": "MIT",
  "MIT licensed": "MIT",
  "BSD 3-Clause": "BSD-3-Clause",
  "BSD 2-Clause": "BSD-2-Clause",
  "Apache 2.0": "Apache-2.0",
  "Apache 2.0 licensed": "Apache-2.0",
  "zlib": "Zlib",
};

function licenseOf(cell: string): License {
  const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(cell.trim());
  const words = (link ? link[1]! : cell).trim();
  const id = SPDX[words];
  if (id) return { license: { id } };
  return { license: { name: words, ...(link ? { url: link[2]! } : {}) } };
}

/** The rows of one markdown table under `## heading` in the notices: the first link of the first cell, and the second cell. */
type Row = { name: string; url: string; prefix: string; note: string; license: string };

function tableRows(notices: string, heading: string): Row[] {
  const start = notices.indexOf(`\n## ${heading}\n`);
  if (start < 0) throw new Error(`the Bun notices have no "## ${heading}" section`);
  const end = notices.indexOf("\n## ", start + 1);
  const section = notices.slice(start, end < 0 ? undefined : end);
  const rows: Row[] = [];
  for (const line of section.split("\n")) {
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length !== 2 || /^-+$/.test(cells[0]!) || cells[0] === "Library" || cells[0] === "Package") continue;
    const m = /^(.*?)\[`?([^`\]]+)`?\]\(([^)]+)\)(.*)$/.exec(cells[0]!);
    if (!m) throw new Error(`a row of "## ${heading}" in the Bun notices names no linked project: ${cells[0]}`);
    rows.push({ prefix: m[1]!.trim(), name: m[2]!.trim(), url: m[3]!, note: m[4]!.trim(), license: cells[1]! });
  }
  if (rows.length === 0) throw new Error(`the Bun notices' "## ${heading}" section lists nothing`);
  return rows;
}

/** bun.lock's packages: name and version, from each "name": ["name@version", ...] entry. */
function lockPackages(lock: string): { name: string; version: string }[] {
  const out: { name: string; version: string }[] = [];
  for (const m of lock.matchAll(/^\s*"[^"]+":\s*\["((?:@[^/@"]+\/)?[^@"]+)@([^"]+)"/gm)) out.push({ name: m[1]!, version: m[2]! });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The property that names the commit. */
const COMMIT = "rightnow:commit";

/** The commit a folder of this repository stands at, or null where there is none to read (a copy without git). */
export function headCommit(dir: string): string | null {
  try {
    const r = Bun.spawnSync(["git", "-C", dir, "rev-parse", "--verify", "HEAD"], { stdout: "pipe", stderr: "ignore" });
    const said = r.stdout.toString().trim();
    return r.exitCode === 0 && /^[0-9a-f]{40}$/.test(said) ? said : null;
  } catch {
    return null;
  }
}

/** The commit a release's bill of materials names, or null: releases up to 2.6.26 name none. */
export function bomCommit(text: string): string | null {
  const said = (JSON.parse(text) as { metadata?: { component?: { properties?: { name?: unknown; value?: unknown }[] } } }).metadata?.component?.properties;
  const values = Array.isArray(said) ? said.filter((p) => p?.name === COMMIT).map((p) => p.value) : [];
  if (values.length === 0) return null;
  if (values.length > 1 || typeof values[0] !== "string" || !/^[0-9a-f]{40}$/.test(values[0])) throw new Error("the bill of materials names no one commit");
  return values[0];
}

export interface BomInput {
  version: string;
  /** The commit the binaries were built from, where it is known. */
  commit?: string | null;
  bunVersion: string;
  /** scripts/BUN-RUNTIME-NOTICES.txt, for bunVersion. */
  notices: string;
  /** bun.lock. */
  lock: string;
  /** Each binary of the release and its SHA-256, as SHA256SUMS lists it. */
  binaries: readonly { file: string; sha256: string }[];
}

/** The release's bill of materials, as an object (bomText writes it). */
export function bomOf(i: BomInput): Record<string, unknown> {
  if (!i.notices.includes(`Bun runtime notices, Bun ${i.bunVersion}`)) throw new Error(`the Bun notices are not for Bun ${i.bunVersion}`);
  if (!i.notices.includes("Bun statically links JavaScriptCore")) throw new Error("the Bun notices no longer say Bun links JavaScriptCore: read them again before writing the bill of materials");
  const bun = `bun@${i.bunVersion}`;
  const statically = `Linked statically in the Bun runtime ${i.bunVersion} every binary carries.`;
  // A row's words beside its link, as the notices write them: a version ("78"), where it is linked ("(on Windows)"), or
  // what of the project it is ("A fork of", "Parts of").
  const linked = tableRows(i.notices, "Linked libraries").map((r) => {
    const version = /^[0-9]+(?:\.[0-9]+)*$/.test(r.note) ? r.note : null;
    const where = /^\((on [^)]+)\)$/.exec(r.note)?.[1] ?? null;
    const more = [r.prefix ? `${r.prefix} ${r.name}.` : null, where ? `Linked ${where} only.` : null, !version && !where && r.note ? `${r.note}.` : null];
    return {
      type: "library",
      "bom-ref": `linked:${r.name}`,
      name: r.name,
      ...(version ? { version } : {}),
      scope: "required",
      licenses: [licenseOf(r.license)],
      description: [statically, ...more].filter((x): x is string => x !== null).join(" "),
      externalReferences: [{ type: "website", url: r.url }],
    };
  });
  const polyfills = tableRows(i.notices, "Polyfills").map((r) => ({
    type: "library",
    "bom-ref": `polyfill:${r.name}`,
    name: r.name,
    scope: "optional",
    licenses: [licenseOf(r.license)],
    purl: `pkg:npm/${r.name}`,
    description: `Embedded in the Bun runtime ${i.bunVersion}, and used only when the code imports it.`,
    externalReferences: [{ type: "website", url: r.url }],
  }));
  const tools = lockPackages(i.lock).map((p) => ({
    type: "library",
    "bom-ref": `build:${p.name}@${p.version}`,
    name: p.name,
    version: p.version,
    scope: "excluded",
    purl: `pkg:npm/${p.name.replace("@", "%40")}@${p.version}`,
    description: "A build tool from bun.lock: it builds the binaries and is not in them.",
  }));
  const binaries = [...i.binaries].sort((a, b) => a.file.localeCompare(b.file)).map((b) => ({
    type: "file",
    "bom-ref": `file:${b.file}`,
    name: b.file,
    version: i.version,
    hashes: [{ alg: "SHA-256", content: b.sha256 }],
  }));
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    version: 1,
    metadata: {
      component: {
        type: "application",
        "bom-ref": "rightnow-cli",
        name: "rightnow-cli",
        version: i.version,
        supplier: { name: "RightNow AI", url: ["https://www.rightnowai.co"] },
        purl: `pkg:npm/rightnow-cli@${i.version}`,
        description: `The rightnow command-line tool, compiled with Bun ${i.bunVersion} into standalone binaries. It has no runtime dependencies of its own.`,
        ...(i.commit ? { properties: [{ name: COMMIT, value: i.commit }] } : {}),
      },
    },
    components: [
      ...binaries,
      {
        type: "framework",
        "bom-ref": bun,
        name: "bun",
        version: i.bunVersion,
        scope: "required",
        licenses: [{ license: { id: "MIT" } }],
        purl: `pkg:github/oven-sh/bun@bun-v${i.bunVersion}`,
        description: "The Bun runtime every binary carries.",
        externalReferences: [{ type: "vcs", url: `https://github.com/oven-sh/bun/tree/bun-v${i.bunVersion}` }],
      },
      {
        type: "library",
        "bom-ref": "linked:JavaScriptCore",
        name: "JavaScriptCore (WebKit)",
        scope: "required",
        licenses: [{ license: { name: "LGPL-2" } }],
        description: `${statically} Bun's patched WebKit is published, so the runtime can be relinked.`,
        externalReferences: [{ type: "vcs", url: "https://github.com/oven-sh/webkit" }],
      },
      ...linked,
      ...polyfills,
      ...tools,
    ],
    dependencies: [
      { ref: "rightnow-cli", dependsOn: [bun] },
      ...binaries.map((b) => ({ ref: b["bom-ref"], dependsOn: [bun] })),
      { ref: bun, dependsOn: ["linked:JavaScriptCore", ...linked.map((l) => l["bom-ref"]), ...polyfills.map((p) => p["bom-ref"])] },
    ],
  };
}

/** The bill of materials as the release ships it: two-space JSON and one final newline. */
export const bomText = (i: BomInput): string => `${JSON.stringify(bomOf(i), null, 2)}\n`;
