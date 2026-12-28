// The names people type to install the CLI. The plain name `rightnow` is not ours on npm (npm refuses it beside the
// older package `right-now`) nor on PyPI, so an install line that names it would install someone else's code. Every
// install line in the README, the docs, the CLI's own words and the package README names `@rightnowai/cli` or
// `rightnow-cli`; the command itself is still `rightnow`.
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NPM_PACKAGE, PYPI_PACKAGE } from "../src/core/packages.ts";
import { FIRST_LINES, packageReadme } from "../scripts/package-readme.ts";

const ROOT = join(import.meta.dir, "..");

// A bare `rightnow` right after an install verb: not followed by a dash, a slash, a dot or a word character, so
// `rightnow-cli` and `@rightnowai/cli` pass and `npx rightnow --help` does not.
const BARE = "rightnow(?![\\w./@-])";
const REFUSED: [string, RegExp][] = [
  ["npx rightnow", new RegExp(`\\bnpx\\s+(?:(?:-y|--yes)\\s+)?${BARE}`)],
  ["npm i -g rightnow", new RegExp(`\\bnpm\\s+(?:i|install|add)\\s+(?:(?:-g|--global)\\s+)?${BARE}`)],
  // `pip install` also catches `python -m pip install`.
  ["pip install rightnow", new RegExp(`\\bpip3?\\s+install\\s+(?:(?:-U|--upgrade|--user)\\s+)*${BARE}`)],
  ["uvx rightnow", new RegExp(`\\buvx\\s+${BARE}`)],
  ["uv tool install rightnow", new RegExp(`\\buv\\s+tool\\s+(?:install|run)\\s+${BARE}`)],
  ["pipx install rightnow", new RegExp(`\\bpipx\\s+(?:install|run)\\s+${BARE}`)],
];

function bareLines(text: string): string[] {
  const hits: string[] = [];
  text.split("\n").forEach((line, i) => {
    for (const [name, r] of REFUSED) if (r.test(line)) hits.push(`${i + 1}: ${name}: ${line.trim()}`);
  });
  return hits;
}

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && ext.test(e.name))
    .map((e) => join(e.parentPath, e.name));
}

describe("install names", () => {
  it("knows a bare name from ours", () => {
    for (const line of ["npx rightnow", "npx -y rightnow --help", "npm i -g rightnow", "npm install rightnow", "pip install rightnow",
      "pip install -U rightnow", "python -m pip install rightnow", "uvx rightnow", "uv tool install rightnow", "pipx install rightnow"]) {
      expect(bareLines(line)).toHaveLength(1);
    }
    for (const line of ["npx rightnow-cli", "npm i -g rightnow-cli", "npm i -g @rightnowai/cli", "npx -y @rightnowai/cli --help",
      "pip install rightnow-cli", "uv tool install rightnow-cli", "pipx install rightnow-cli", "uvx --from rightnow-cli rightnow --version",
      "pipx run --spec rightnow-cli rightnow --version", "rightnow doctor"]) {
      expect(bareLines(line)).toEqual([]);
    }
  });

  it("keeps the two installer commands in separate blocks for their own shells", () => {
    const readme = readFileSync(join(ROOT, "README.md"), "utf8").replaceAll("\r\n", "\n");
    const install = readme.split("## Install\n")[1]!.split("\n## ")[0]!;
    expect(install).toContain("```sh\ncurl -fsSL https://www.rightnowai.co/cli/install.sh | sh\n```");
    expect(install).toContain("```powershell\nirm https://www.rightnowai.co/cli/install.ps1 | iex\n```");
  });

  it("lets a reader copy just one install or one npx invocation from either package README", () => {
    for (const pypi of [true, false]) {
      const readme = packageReadme({ version: "0.1.4", pypi });
      const install = readme.split("## Install\n")[1]!.split("\n## ")[0]!;
      const blocks = [...install.matchAll(/^```(sh|powershell)\n([\s\S]*?)\n```$/gm)];
      expect(blocks.map(([, shell, command]) => [shell, command])).toEqual([
        ["sh", "curl -fsSL https://www.rightnowai.co/cli/install.sh | sh"],
        ["powershell", "irm https://www.rightnowai.co/cli/install.ps1 | iex"],
        ["sh", "npm install -g rightnow-cli"],
        ...(pypi ? [["sh", "uv tool install rightnow-cli"], ["sh", "pipx install rightnow-cli"]] : []),
        ["sh", "npx -y rightnow-cli --help"],
      ]);
      expect(readme).not.toContain("Then run `rightnow --help`.");
    }
  });

  it("the package names are the ones we hold", () => {
    expect(NPM_PACKAGE).toBe("@rightnowai/cli");
    expect(PYPI_PACKAGE).toBe("rightnow-cli");
  });

  it("no install line names the bare `rightnow` in the README, the docs, the contracts, the CLI's words (its code and the agent guide and prompt it carries) or the package README", () => {
    const texts: [string, string][] = [
      ...["README.md"].map((f) => [f, readFileSync(join(ROOT, f), "utf8")] as [string, string]),
      ...[...files("docs", /\.(md|json)$/), ...files("contracts", /\.(md|json)$/), ...files("src", /\.(ts|md)$/)]
        .map((f) => [f, readFileSync(f, "utf8")] as [string, string]),
      ["package README (PyPI on)", packageReadme({ version: "0.1.4", pypi: true })],
      ["package README (PyPI off)", packageReadme({ version: "0.1.4", pypi: false })],
    ];
    const hits = texts.flatMap(([name, text]) => bareLines(text).map((h) => `${name}:${h}`));
    expect(hits).toEqual([]);
  });
});

it("whoever opens the README or a registry page first reads whose it is, the one line and the sign-in, in the same words", () => {
  for (const text of [readFileSync(join(ROOT, "README.md"), "utf8"), packageReadme({ version: "0.1.4", pypi: true })]) {
    const at = text.replace(/\r\n/g, "\n").split("\n").indexOf(FIRST_LINES);
    expect(at).toBeGreaterThan(2);
    expect(at).toBeLessThan(9);
  }
});
