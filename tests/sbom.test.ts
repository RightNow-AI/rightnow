import { describe, expect, test } from "bun:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bomCommit, bomOf, bomText, headCommit } from "../scripts/sbom.ts";
import { checkRelease } from "../scripts/release-check.ts";
import { lists } from "../scripts/fetch-release.ts";
import { BOM_FILE } from "../scripts/targets.ts";

/**
 * The release's bill of materials (CLI-7): CycloneDX 1.6, written from the release's own binaries, the pinned Bun
 * notices and bun.lock, the same bytes every time.
 */

const root = join(import.meta.dir, "..");
const notices = readFileSync(join(root, "scripts/BUN-RUNTIME-NOTICES.txt"), "utf8");
const lock = readFileSync(join(root, "bun.lock"), "utf8");
const bunVersion = /^Bun runtime notices, Bun ([0-9.]+)$/m.exec(notices)![1]!;
const binaries = [{ file: "rightnow-linux-x64", sha256: "a".repeat(64) }, { file: "rightnow-windows-x64.exe", sha256: "b".repeat(64) }];
const input = { version: "2.6.17", bunVersion, notices, lock, binaries };
type Component = { type: string; name: string; version?: string; scope?: string; licenses?: { license: { id?: string; name?: string } }[]; hashes?: { alg: string; content: string }[]; purl?: string; "bom-ref": string };

describe("the release's bill of materials", () => {
  test("is CycloneDX 1.6 for rightnow-cli at the release's version, with each binary's SHA-256 and the Bun runtime it carries", () => {
    const bom = bomOf(input) as { bomFormat: string; specVersion: string; metadata: { component: { name: string; version: string; purl: string } }; components: Component[]; dependencies: { ref: string; dependsOn: string[] }[] };
    expect(bom.bomFormat).toBe("CycloneDX");
    expect(bom.specVersion).toBe("1.6");
    expect(bom.metadata.component).toMatchObject({ name: "rightnow-cli", version: "2.6.17", purl: "pkg:npm/rightnow-cli@2.6.17" });
    const files = bom.components.filter((c) => c.type === "file");
    expect(files.map((f) => [f.name, f.hashes![0]!.content])).toEqual([["rightnow-linux-x64", "a".repeat(64)], ["rightnow-windows-x64.exe", "b".repeat(64)]]);
    const bun = bom.components.find((c) => c.name === "bun")!;
    expect(bun).toMatchObject({ version: bunVersion, scope: "required", licenses: [{ license: { id: "MIT" } }] });
    expect(bom.dependencies.find((d) => d.ref === "rightnow-cli")!.dependsOn).toEqual([bun["bom-ref"]]);
    // No time and no random serial: the same release writes the same bytes, which the release scan relies on.
    expect(bomText(input)).toBe(bomText(input));
    expect(bomText(input)).not.toMatch(/timestamp|serialNumber/);
  });

  test("names the commit the binaries were built from, once, and nothing where it is not known", () => {
    const commit = "c".repeat(40);
    expect(bomCommit(bomText({ ...input, commit }))).toBe(commit);
    expect(bomText({ ...input, commit: null })).toBe(bomText(input));
    expect(bomCommit(bomText(input))).toBeNull();
    const bom = bomOf({ ...input, commit }) as { metadata: { component: { properties: object[] } } };
    for (const properties of [[...bom.metadata.component.properties, ...bom.metadata.component.properties], [{ name: "rightnow:commit", value: "main" }], [{ name: "rightnow:commit" }]])
      expect(() => bomCommit(JSON.stringify({ metadata: { component: { properties } } }))).toThrow("names no one commit");
    expect(headCommit(root)).toMatch(/^[0-9a-f]{40}$/);
    expect(headCommit(join(root, "no-such-folder"))).toBeNull();
  });

  test("lists every library the Bun notices name, with the license they state, and the build tools as excluded", () => {
    const comps = (bomOf(input) as { components: Component[] }).components;
    const linkedRows = notices.slice(notices.indexOf("## Linked libraries"), notices.indexOf("## Polyfills")).split("\n").filter((l) => /^\| .*\[/.test(l));
    const linked = comps.filter((c) => c["bom-ref"].startsWith("linked:"));
    // JavaScriptCore, then one per row of the table.
    expect(linked.length).toBe(linkedRows.length + 1);
    expect(linked.every((c) => c.scope === "required" && c.licenses!.length === 1)).toBe(true);
    expect(comps.find((c) => c.name === "mimalloc")!.licenses).toEqual([{ license: { id: "MIT" } }]);
    expect(comps.find((c) => c.name === "simdutf")!.licenses).toEqual([{ license: { id: "Apache-2.0" } }]);
    expect(comps.find((c) => c.name === "tinycc")!.licenses).toEqual([{ license: { name: "LGPL v2.1" } }]);
    expect(comps.find((c) => c.name === "libicu")!.version).toBe("78");
    expect(comps.find((c) => c.name === "boringssl")!.licenses![0]!.license.name).toBe("several licenses");
    const polyfills = comps.filter((c) => c["bom-ref"].startsWith("polyfill:"));
    expect(polyfills.length).toBeGreaterThan(10);
    expect(polyfills.every((c) => c.scope === "optional")).toBe(true);
    const tools = comps.filter((c) => c.scope === "excluded");
    expect(tools.map((t) => t.name)).toContain("typescript");
    expect(tools.find((t) => t.name === "@types/bun")!.purl).toMatch(/^pkg:npm\/%40types\/bun@/);
  });

  test("refuses notices of another Bun, or notices that no longer say what the runtime links", () => {
    expect(() => bomOf({ ...input, bunVersion: "0.0.1" })).toThrow(/not for Bun 0\.0\.1/);
    expect(() => bomOf({ ...input, notices: notices.replace("Bun statically links JavaScriptCore", "Bun uses JavaScriptCore") })).toThrow(/JavaScriptCore/);
    expect(() => bomOf({ ...input, notices: notices.replace("## Polyfills", "## Something else") })).toThrow(/Polyfills/);
  });

  test("the release check takes a release that lists it, holds it to SHA256SUMS, and takes one from before it", async () => {
    expect(lists(`${"c".repeat(64)}  ${BOM_FILE}\n`, BOM_FILE)).toBe(true);
    expect(lists(`${"c".repeat(64)}  ${BOM_FILE}.bak\n`, BOM_FILE)).toBe(false);
    const { fakeRelease } = await import("./release-fakes.ts");
    const dir = mkdtempSync(join(root, "tmp-test-sbom-"));
    try {
      const older = join(dir, "older");
      mkdirSync(older);
      const { installer } = fakeRelease(older, "2.6.17");
      expect(checkRelease(older, installer, "2.6.17").files).not.toContain(BOM_FILE);
      // The same release with the bill listed, signed again under a key the installer text below pins.
      const key = generateKeyPairSync("ed25519");
      const pem = key.publicKey.export({ type: "spki", format: "pem" }).toString().trimEnd();
      const der = key.publicKey.export({ type: "spki", format: "der" });
      const pinned = `RELEASE_KEY_FINGERPRINT="${createHash("sha256").update(der.subarray(der.length - 32)).digest("hex")}"\n\tcat >"$1" <<'RIGHTNOW_RELEASE_KEY'\n${pem}\nRIGHTNOW_RELEASE_KEY\n`;
      const bom = bomText(input);
      writeFileSync(join(older, BOM_FILE), bom);
      const sums = Buffer.from(readFileSync(join(older, "SHA256SUMS"), "utf8") + `${createHash("sha256").update(bom).digest("hex")}  ${BOM_FILE}\n`);
      writeFileSync(join(older, "SHA256SUMS"), sums);
      writeFileSync(join(older, "SHA256SUMS.sig"), sign(null, sums, key.privateKey));
      const r = checkRelease(older, pinned, "2.6.17");
      expect(r.files.at(-1)).toBe(BOM_FILE);
      expect(r.read(BOM_FILE).toString("utf8")).toBe(bom);
      writeFileSync(join(older, BOM_FILE), bom.replace("rightnow-cli", "rightnow-cIi"));
      expect(() => checkRelease(older, pinned, "2.6.17")).toThrow(`dist/${BOM_FILE} does not match SHA256SUMS`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
