/**
 * The names this CLI is published under, in one place so a different pick is one edit.
 * PYPI_PACKAGE is null while PyPI is not one of the channels: every PyPI line (the package README, the upgrade
 * line, the catalog) is drawn only when it is set. The plain names `rightnow` on npm and PyPI are not ours; never print
 * them as an install line.
 */
export const NPM_PACKAGE = "@rightnowai/cli";
/**
 * The npm name the install lines print (the CLI's package is rightnow-cli on npm and PyPI, decided 12-04): a thin
 * package with no binary and no key, which depends on NPM_PACKAGE at the exact same version and runs its launcher, so
 * one launcher checks every start. It is published last, once npm serves NPM_PACKAGE at that version.
 */
export const NPM_PLAIN_PACKAGE = "rightnow-cli";
/**
 * The first version of ours npm serves under NPM_PLAIN_PACKAGE, or null while it serves none. The install lines (the agent
 * guide, the catalog, docs/commands.md, the agent prompt) name npm from the version after it: it is set once
 * `npm view rightnow-cli version` reads that release, so that release's own texts name no npm line and the next do.
 * 2.6.16 is the first: published on 2026-12-16 from its signed files, all nine packages byte for byte the checked
 * tarballs, read back with npm view and installed on seven systems by smoke-release.yml.
 */
export const NPM_LIVE_FROM: string | null = "2.6.16";

/** Release versions have three numeric parts. Compare them in order so 2.10 follows 2.9. */
function atLeast(version: string, liveFrom: string): boolean {
  if (![version, liveFrom].every((v) => /^\d+\.\d+\.\d+$/.test(v))) return false;
  const a = version.split(".").map(Number);
  const b = liveFrom.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}

/** Whether npm is a channel of `version`. */
export function npmChannel(version: string, liveFrom: string | null = NPM_LIVE_FROM): boolean {
  return liveFrom !== null && atLeast(version, liveFrom);
}

export const PYPI_PACKAGE: string | null = "rightnow-cli";
/** Never advertise the older 1.x project. Our release workflow publishes from 2.0.0 onward. */
export const PYPI_FIRST_VERSION = "2.0.0";
/** The first release on PyPI with all seven wheels and verified publisher attestations. */
export const PYPI_LIVE_FROM: string | null = "2.6.18";

export function pypiChannel(version: string, liveFrom: string | null = PYPI_LIVE_FROM): boolean {
  return PYPI_PACKAGE !== null && liveFrom !== null && atLeast(liveFrom, PYPI_FIRST_VERSION) && atLeast(version, liveFrom);
}

/** Name the genuine packages without adding any install commands to an agent's instructions. */
export function packageNames(packages: { npm: string; npm_scoped: string; pypi: string | null }, npmLive: boolean): string {
  if (!npmLive) return packages.pypi ? `No npm package carries this release. Its only PyPI package is ${packages.pypi}.` : "No npm or PyPI package carries this release.";
  const npm = `${packages.npm} on npm (the same as ${packages.npm_scoped})`;
  return packages.pypi ? `The CLI's only packages are ${npm} and ${packages.pypi} on PyPI.` : `The CLI's only package is ${npm}.`;
}

/** The public source of the CLI, which every package names as its repository (the home page is DOCS_URL). */
export const SOURCE_URL = "https://github.com/RightNow-AI/rightnow";

/**
 * What the CLI is for, in the words the npm and PyPI listings show: the one product as RightNow's site says it, with no
 * price, gain, model or card name.
 */
export const DESCRIPTION =
  "The rightnow command: optimization as a service for any AI model on any chip, with kernels optimized for your hardware. Every speed-up is measured beside the stock engine, and the kit runs on your own GPUs.";

/** The listings' keywords, the same on npm and PyPI: plain words of what the CLI is for, never a model or a card. */
export const KEYWORDS = ["rightnow", "optimization", "model-optimization", "hugging-face", "gpu", "gpu-kernels", "llm", "cli", "mcp", "coding-agent"] as const;

/** The CLI's docs page on RightNow's site: the listings' home page and the README's first link. */
export const DOCS_URL = "https://www.rightnowai.co/docs/optimizations/cli";

/**
 * The variables Bun reads from the environment before rightnow's own code starts. The release binary carries the Bun
 * runtime, and no compile flag turns these off (scripts/targets.ts): a preload BUN_OPTIONS names runs inside rightnow,
 * one that is not there stops every command, --version included, and BUN_BE_BUN starts the binary as Bun itself. The
 * installers and the npm launcher start the binary without them, and doctor names the ones set where it runs.
 */
export const BUN_RUNTIME_ENV = ["BUN_OPTIONS", "BUN_BE_BUN"] as const;
