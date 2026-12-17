/**
 * The README of the published packages: the npm packages rightnow-cli and @rightnowai/cli and, when
 * PyPI is one of the release's channels, the PyPI wheels' description. One text for both registries, so they never say
 * different things:
 *
 *   bun run scripts/package-readme.ts [--version <x.y.z>] [--pypi]
 *
 * It opens with the one product in the words RightNow's site says it (no price, gain, model or card name), and the CLI's
 * docs page. The install lines come in the order of the docs: the signed installer first, then uv and pipx for a Python
 * environment or a GPU container, then npm. Only the installer path is called signature-checked: pip checks no
 * signature at install, so the PyPI lines say what a wheel carries and how to check its attestation.
 */
import { DOCS_URL, NPM_PACKAGE, NPM_PLAIN_PACKAGE, PYPI_PACKAGE, SOURCE_URL } from "../src/core/packages.ts";
import { DOWNLOAD_BASE, INSTALL_PS1_URL, INSTALL_URL, versionArg } from "./targets.ts";

export type ReadmeOptions = { version: string; /** PyPI is one of this release's channels. */ pypi: boolean };

export function packageReadme({ version, pypi }: ReadmeOptions): string {
  const py = pypi && PYPI_PACKAGE ? PYPI_PACKAGE : null;
  const lines = [
    "# rightnow",
    "",
    "The RightNow CLI. Optimization as a service for any Hugging Face model, with kernels custom-tuned for your GPUs.",
    "Every speed-up is measured beside the stock engine. You buy the kit after the result, and it runs on your own GPUs.",
    "",
    "From a terminal or a coding agent: check a model, ask for the run, follow it, then pull, verify and serve the kit",
    "on your own GPUs. The command is `rightnow`.",
    "",
    `The guide: ${DOCS_URL}`,
    "",
    "## Install",
    "",
    "The signed installer checks every download against the RightNow release key before it installs anything:",
    "",
    "```sh",
    `curl -fsSL ${INSTALL_URL} | sh`,
    "```",
    "",
    "```powershell",
    `irm ${INSTALL_PS1_URL} | iex`,
    "```",
    "",
    ...(py
      ? [
          "In a Python environment or a GPU container:",
          "",
          "```sh",
          `uv tool install ${py}`,
          `pipx install ${py}`,
          "```",
          "",
        ]
      : []),
    "With npm (Node 18 or newer):",
    "",
    "```sh",
    `npm i -g ${NPM_PLAIN_PACKAGE}`,
    `npx -y ${NPM_PLAIN_PACKAGE} --help`,
    "```",
    "",
    `${NPM_PACKAGE} is the same command under its scoped name: install one of the two, not both.`,
    "",
    "Then run `rightnow --help`. On Alpine, the musl build needs libstdc++: `apk add --no-cache libstdc++`.",
    "",
    "## What this package carries",
    "",
    "The binaries are built and signed by RightNow; this package carries those exact bytes, checked against",
    "SHA256SUMS.sig before packing.",
    "",
    `- npm: the \`rightnow\` command checks its binary against the signed SHA256SUMS, with the release key it pins,`,
    "  before every start.",
    ...(py
      ? [
          "- PyPI: pip checks no signature at install. Each wheel is published by our release workflow, with a public",
          "  attestation. To check one:",
          `  \`python -m pypi_attestations verify pypi --repository ${SOURCE_URL} pypi:<wheel file name>\``,
        ]
      : []),
    "",
    "## Links",
    "",
    `- Docs: ${DOCS_URL}`,
    `- Source: ${SOURCE_URL}`,
    `- Signed downloads: ${DOWNLOAD_BASE}/${version}/SHA256SUMS and SHA256SUMS.sig`,
    `- npm: https://www.npmjs.com/package/${NPM_PLAIN_PACKAGE} (also ${NPM_PACKAGE})`,
    ...(py ? [`- PyPI: https://pypi.org/project/${py}/`] : []),
    "",
  ];
  return lines.join("\n");
}

if (import.meta.main) {
  process.stdout.write(packageReadme({ version: versionArg(), pypi: process.argv.includes("--pypi") }));
}
