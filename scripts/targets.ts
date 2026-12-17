import { VERSION } from "../src/core/version.ts";

/** The platforms a release ships, and the Bun target each is compiled for. Read by build.ts and catalog.ts. */
export const TARGETS: Readonly<Record<string, string>> = Object.freeze({
  "linux-x64": "bun-linux-x64-baseline",
  "linux-arm64": "bun-linux-arm64",
  "linux-x64-musl": "bun-linux-x64-musl-baseline",
  "linux-arm64-musl": "bun-linux-arm64-musl",
  "darwin-arm64": "bun-darwin-arm64",
  "darwin-x64": "bun-darwin-x64-baseline",
  "windows-x64": "bun-windows-x64-baseline",
});

/**
 * The flags every release binary is compiled with (build.ts), after `bun build --compile`. A compiled Bun binary loads
 * .env, bunfig.toml, tsconfig.json and package.json from the folder it runs in unless told not to: a customer's project
 * folder could then set RIGHTNOW_* names (the API address among them). The release binary reads no file it was not asked to.
 */
export const COMPILE_FLAGS: readonly string[] = Object.freeze([
  "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", "--no-compile-autoload-tsconfig", "--no-compile-autoload-package-json",
  "--minify", "--sourcemap=none",
]);

/**
 * What no compile flag covers (Bun 1.4.2): the variables Bun reads from the environment before the binary's own code
 * starts. A stray preload in BUN_OPTIONS stops every command, --version included, and BUN_BE_BUN starts the binary as
 * Bun. install.sh, install.ps1 and the npm launcher (scripts/npm/launcher.cjs) start the binary without them, and doctor
 * names the ones set where it runs.
 */
export { BUN_RUNTIME_ENV } from "../src/core/packages.ts";

/**
 * The agent guide a release lists in SHA256SUMS (from 2.1.1): the same bytes the binaries carry (src/agent/text.ts
 * GUIDE), so the signed list names the hash `rightnow guide --check` compares the site's copy with. A release before
 * 2.1.1 does not list it.
 */
export const GUIDE_FILE = "agent-guide.md";

/**
 * The bill of materials a release lists in SHA256SUMS (from 2.6.17, scripts/sbom.ts): CycloneDX 1.6 JSON, written from
 * the release's own binaries, the Bun notices and bun.lock. A release before 2.6.17 does not list it.
 */
export const BOM_FILE = "rightnow-cli.cdx.json";

export const binaryName = (platform: string): string => `rightnow-${platform}${platform.startsWith("windows") ? ".exe" : ""}`;

/** The release a release script works on: `--version <x.y.z>`, else this checkout's own (src/core/version.ts). */
export function versionArg(argv: readonly string[] = process.argv.slice(2)): string {
  const i = argv.indexOf("--version");
  if (i < 0) return VERSION;
  const v = argv[i + 1] ?? "";
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`--version takes a release version like 2.0.0, not ${JSON.stringify(v)}`);
  return v;
}

/** Every download stays on a RightNow host name: the installer, each binary, SHA256SUMS and its signature. */
export const DOWNLOAD_BASE = "https://releases.rightnowai.co/rightnow-cli";

/**
 * The installer is served by the website, not from the bucket that holds the binaries: someone able to write
 * one of the two still cannot change both the checks and the files they check.
 */
export const INSTALL_URL = "https://www.rightnowai.co/cli/install.sh";

/** The same, for Windows PowerShell 5.1 and PowerShell 7 with no Git Bash (scripts/install.ps1, served beside install.sh). */
export const INSTALL_PS1_URL = "https://www.rightnowai.co/cli/install.ps1";
