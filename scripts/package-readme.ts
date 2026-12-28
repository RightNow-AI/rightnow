/**
 * The README of the published packages: the npm packages rightnow-cli and @rightnowai/cli and, when
 * PyPI is one of the release's channels, the PyPI wheels' description. One text for both registries, so they never say
 * different things:
 *
 *   bun run scripts/package-readme.ts [--version <x.y.z>] [--pypi]
 *
 * It opens with the one product in the words RightNow's site says it (no price, gain, model or card name), and the CLI's
 * docs page. The install lines come in the order of the docs: the signed installer first, npm for Windows and wherever Node is there,
 * the PowerShell line for a Windows without it, then uv and pipx for a Python environment or a GPU container. Only the installer path is called signature-checked: pip checks no
 * signature at install, so the PyPI lines say what a wheel carries and how to check its attestation.
 */
import { DOCS_URL, FIRST_SENTENCE, NPM_GET, NPM_IN_WSL, NPM_PACKAGE, NPM_PLAIN_PACKAGE, PYPI_PACKAGE, SOURCE_URL } from "../src/core/packages.ts";
import { DOWNLOAD_BASE, INSTALL_PS1_URL, INSTALL_URL, versionArg } from "./targets.ts";

export type ReadmeOptions = { version: string; /** PyPI is one of this release's channels. */ pypi: boolean };

/** Keep each alternative independently copyable in both registries and the command reference. */
export function pythonInstallLines(uv: string, pipx: string): string[] {
  return [
    "In a Python environment or a GPU container, choose one command.",
    "", "With uv",
    "", "```sh", uv, "```", "",
    "Or with pipx",
    "", "```sh", pipx, "```",
  ];
}

/** What a coding agent that was only asked to set up the CLI looks for: whose page this is, the one line, what is checked, the other program of that name, the sign-in. README.md has the same. */
export const FIRST_LINES = "This is RightNow AI's own command line, `rightnow`. Install it with one line. " +
  `On Linux, macOS or Git Bash: \`curl -fsSL ${INSTALL_URL} | sh\`. On Windows, in PowerShell: \`irm ${INSTALL_PS1_URL} | iex\`. ` +
  "The installer checks RightNow's signature on the release before it puts a file in place. Another program on the computer can also be named `rightnow`. " +
  "The installer never overwrites it, says so and prints the full path of this one. Then sign in with `rightnow login`.";

export function packageReadme({ version, pypi }: ReadmeOptions): string {
  const py = pypi && PYPI_PACKAGE ? PYPI_PACKAGE : null;
  const lines = [
    "# rightnow",
    "",
    FIRST_SENTENCE,
    "",
    FIRST_LINES,
    "",
    "Our engine generates kernels for your model. Every speed-up is measured beside the stock engine, and the kit runs on your own GPUs. The check says the most a run can cost, with its kit inside.",
    "",
    "From a terminal or a coding agent: check a model, ask for the run, follow it, then pull, verify and serve the kit",
    "on your own GPUs. The command is `rightnow`.",
    "",
    `The guide: ${DOCS_URL}`,
    "",
    "## Install",
    "",
    "Choose one install method. For updates, keep the same package name and install method.",
    "For a project or virtual environment, update the CLI there. Use a global update only for a global install.",
    "",
    "The signed installer checks every download against the RightNow release key before it installs anything.",
    "",
    "**Linux, macOS or Git Bash on Windows**",
    "",
    "```sh",
    `curl -fsSL ${INSTALL_URL} | sh`,
    "```",
    "",
    "**Windows, in PowerShell**",
    "",
    "```powershell",
    `irm ${INSTALL_PS1_URL} | iex`,
    "```",
    "",
    "**With npm (Node 18 or newer)**",
    "",
    "```sh",
    NPM_GET,
    "```",
    "",
    "In PowerShell, type `npm.cmd` in place of `npm` if it lets no script run.",
    "",
    NPM_IN_WSL,
    "",
    ...(py ? [...pythonInstallLines(`uv tool install ${py}`, `pipx install ${py}`), ""] : []),
    "**Or try the help once with npx**",
    "",
    "npx can download the package. It does not add a permanent `rightnow` command.",
    "",
    "```sh",
    `npx -y ${NPM_PLAIN_PACKAGE} --help`,
    "```",
    "",
    `${NPM_PACKAGE} is the same command under its scoped name: install one of the two, not both.`,
    "",
    "After installing, run `rightnow --help` using the full path or launcher for your chosen copy.",
    "",
    "On Alpine, the musl build needs libstdc++: `apk add --no-cache libstdc++`.",
    "",
    "## Make a model fast on your own GPU",
    "",
    "On the computer with the GPU:",
    "",
    "```sh",
    "rightnow optimize ORG/NAME --gpu here",
    "```",
    "",
    "It signs you in, reads the GPU, checks the model and shows the most that a run can cost. It asks before it lends",
    "the computer to one run. Then it gives you the link to the finished order. Only you pay and press Start there.",
    "",
    "To let your coding agent do it, run `rightnow setup` once.",
    "",
    "## What this package carries",
    "",
    "RightNow signs the release checksum list. Before packing, the release workflow verifies",
    "the signature in `SHA256SUMS.sig` and compares each program with its entry in `SHA256SUMS`.",
    "",
    "## Check an npm installation",
    "",
    `The \`${NPM_PLAIN_PACKAGE}\` wrapper starts the \`${NPM_PACKAGE}\` launcher. The launcher selects the platform package`,
    `(for example, \`${NPM_PACKAGE}-linux-x64\`). Before each start it uses its bundled public key to verify`,
    "the signed checksum list and compares the native program with its entry.",
    "",
    "Before first use, check the packages in the installation you plan to run. In a dedicated npm project,",
    "run the following commands with a current npm client. The signature audit contacts your registry.",
    "",
    "```sh",
    "npm ls --all",
    "npm audit signatures",
    "```",
    "",
    "Check each installed layer at the same exact version. A passing audit alone does not establish",
    "that every package has a verified provenance attestation. Check each archive digest, the public",
    `packaging commit in [RightNow's source](${SOURCE_URL}) and \`.github/workflows/registries.yml\`.`,
    "The registry attestation identifies the packaging workflow. The signed list covers the native program.",
    "",
    `[Check the installed program independently](${SOURCE_URL}/blob/main/docs/check-npm-install.md)`,
    "using your approved release key and checksum list. Stop if required evidence is missing or differs.",
    ...(py
      ? [
          "",
          "## Check a Python wheel",
          "",
          "pip does not check the RightNow release signature during installation. To verify the publisher",
          "attestation on PyPI, use a Python environment with `pypi-attestations` installed. This example",
          "checks the Windows x64 wheel. For another platform, use the exact wheel filename listed on PyPI.",
          "The verifier contacts PyPI.",
          "",
          "```sh",
          `python -I -B -m pypi_attestations verify pypi --repository ${SOURCE_URL} "pypi:${py.replaceAll("-", "_")}-${version}-py3-none-win_amd64.whl"`,
          "```",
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
