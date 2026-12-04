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

export const binaryName = (platform: string): string => `rightnow-${platform}${platform.startsWith("windows") ? ".exe" : ""}`;

/** Every download stays on a RightNow host name: the installer, each binary, SHA256SUMS and its signature. */
export const DOWNLOAD_BASE = "https://releases.rightnowai.co/rightnow-cli";

/**
 * The installer is served by the website, not from the bucket that holds the binaries: someone able to write
 * one of the two still cannot change both the checks and the files they check.
 */
export const INSTALL_URL = "https://www.rightnowai.co/cli/install.sh";

/** The same, for Windows PowerShell 5.1 and PowerShell 7 with no Git Bash (scripts/install.ps1, served beside install.sh). */
export const INSTALL_PS1_URL = "https://www.rightnowai.co/cli/install.ps1";
