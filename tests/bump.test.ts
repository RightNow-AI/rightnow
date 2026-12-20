// One version everywhere: scripts/bump.ts moves it in every file that writes it, the committed catalog is the one the
// code builds, and PyPI lines appear only for a version PyPI can serve.
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { agentPromptTemplate } from "../scripts/agent-prompt.ts";
import { BUMPED, bumpTexts, compareVersions } from "../scripts/bump.ts";
import { buildCatalog, catalogMarkdown, PYPI_FIRST_VERSION, pypiChannel } from "../scripts/catalog.ts";
import { packageReadme } from "../scripts/package-readme.ts";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE, PYPI_PACKAGE } from "../src/core/packages.ts";
import { VERSION } from "../src/core/version.ts";

const ROOT = join(import.meta.dir, "..");
const texts = Object.fromEntries(BUMPED.map((f) => [f, readFileSync(join(ROOT, f), "utf8")])) as Parameters<typeof bumpTexts>[0];

describe("bump", () => {
  it("the same version again changes nothing", () => {
    expect(bumpTexts(texts, VERSION, VERSION)).toEqual(texts);
  });

  it("a new version reaches VERSION, package.json, both floors and every example, and nothing else", () => {
    const next = bumpTexts(texts, VERSION, "7.8.9");
    expect(next["src/core/version.ts"]).toContain('export const VERSION = "7.8.9";');
    expect(JSON.parse(next["package.json"]).version).toBe("7.8.9");
    expect(next["scripts/install.sh"]).toContain('MIN_RELEASE="7.8.9"');
    expect(next["scripts/install.ps1"]).toMatch(/^\s*\$MIN_RELEASE = '7\.8\.9'$/m);
    for (const f of BUMPED) expect(next[f]).not.toMatch(new RegExp(`(?<![\\d.])${VERSION.replaceAll(".", "\\.")}(?![\\d.]*\\d)`));
    // Only the lines that named the version changed.
    for (const f of BUMPED) {
      const before = texts[f].split("\n");
      const after = next[f].split("\n");
      expect(after.length).toBe(before.length);
      before.forEach((line, i) => {
        if (line !== after[i]) expect(line).toContain(VERSION);
      });
    }
  });

  it("refuses a version that is not x.y.z or that moves down", () => {
    expect(() => bumpTexts(texts, VERSION, "v0.2.0")).toThrow("not a version");
    expect(() => bumpTexts(texts, VERSION, "0.2")).toThrow("not a version");
    expect(() => bumpTexts(texts, "0.1.3", "0.1.2")).toThrow("only moves up");
  });

  it("refuses a file that does not hold the version line once", () => {
    expect(() => bumpTexts({ ...texts, "package.json": "{}\n" }, VERSION, "7.8.9")).toThrow("package.json holds 0");
  });

  it("compares versions by number", () => {
    expect(compareVersions("0.1.10", "0.1.9")).toBe(1);
    expect(compareVersions("2.0.0", "10.0.0")).toBe(-1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("package.json names VERSION", () => {
    expect(JSON.parse(texts["package.json"]).version).toBe(VERSION);
  });
});

describe("the committed catalog", () => {
  it("docs/commands.json and docs/commands.md are what scripts/catalog.ts builds", () => {
    const catalog = buildCatalog();
    expect(JSON.parse(readFileSync(join(ROOT, "docs/commands.json"), "utf8"))).toEqual(JSON.parse(JSON.stringify(catalog)));
    expect(readFileSync(join(ROOT, "docs/commands.md"), "utf8")).toBe(catalogMarkdown(catalog));
  });

  it("PyPI is a channel only once PyPI carries ours, and never below 2.0.0, so no line installs the older release", () => {
    expect(PYPI_FIRST_VERSION).toBe("2.0.0");
    const named = PYPI_PACKAGE !== null;
    expect(pypiChannel("2.0.0", null)).toBe(false);
    expect(pypiChannel("1.0.1", "1.0.1")).toBe(false);
    expect(pypiChannel("2.0.0", "2.0.0")).toBe(named);
    expect(pypiChannel("2.3.1", "2.0.0")).toBe(named);
    expect(pypiChannel("2.0.0", "2.1.0")).toBe(false);
    const catalog = buildCatalog();
    const shown = pypiChannel(VERSION);
    expect(catalog.packages).toEqual({ npm: NPM_PLAIN_PACKAGE, npm_scoped: NPM_PACKAGE, pypi: shown ? PYPI_PACKAGE : null });
    expect(catalog.install.uv).toBe(shown ? `uv tool install ${PYPI_PACKAGE}` : null);
    expect(catalog.install.pipx).toBe(shown ? `pipx install ${PYPI_PACKAGE}` : null);
    expect(catalogMarkdown(catalog).includes("pipx install")).toBe(shown);
  });

  it("offers the verified Python distribution as two separate, single-command alternatives", () => {
    expect(pypiChannel("2.6.17")).toBe(false);
    expect(pypiChannel("2.6.18")).toBe(true);
    expect(pypiChannel("2.10.0")).toBe(true);
    const catalog = buildCatalog();
    expect(catalog.packages.pypi).toBe("rightnow-cli");
    for (const text of [catalogMarkdown(catalog), packageReadme({ version: VERSION, pypi: true })]) {
      const blocks = [...text.matchAll(/```sh\n([\s\S]*?)\n```/g)].map((m) => m[1]!);
      expect(blocks.filter((block) => /uv tool install|pipx install/.test(block))).toEqual([
        "uv tool install rightnow-cli", "pipx install rightnow-cli",
      ]);
    }
  });

  it("the agent prompt names exactly the genuine packages", () => {
    const base = { package: NPM_PACKAGE, bin: "rightnow", install: { binary: "curl -fsSL x | sh", npm: `npm i -g ${NPM_PLAIN_PACKAGE}` }, commands: buildCatalog().commands };
    const npm = { npm: NPM_PLAIN_PACKAGE, npm_scoped: NPM_PACKAGE };
    expect(agentPromptTemplate({ ...base, packages: { ...npm, pypi: null } }))
      .toContain(`The CLI's only package is ${NPM_PLAIN_PACKAGE} on npm (the same as ${NPM_PACKAGE}).`);
    expect(agentPromptTemplate({ ...base, packages: { ...npm, pypi: "rightnow-cli" } }))
      .toContain(`The CLI's only packages are ${NPM_PLAIN_PACKAGE} on npm (the same as ${NPM_PACKAGE}) and rightnow-cli on PyPI.`);
    // While npm serves no release of ours, the prompt names no npm package to install.
    const off = { ...base, install: { binary: base.install.binary, npm: null } };
    const plain = agentPromptTemplate({ ...off, packages: { ...npm, pypi: null } });
    expect(plain).toContain("Install nothing else. No npm or PyPI package carries this release.");
    expect(plain).not.toContain(`${NPM_PLAIN_PACKAGE} on npm`);
    expect(agentPromptTemplate({ ...off, packages: { ...npm, pypi: "rightnow-cli" } })).toContain("No npm package carries this release. Its only PyPI package is rightnow-cli.");
  });
});
