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
 * The first version of ours npm serves under NPM_PLAIN_PACKAGE, or null while it serves none. npm holds rightnow-cli
 * 0.0.1 and @rightnowai/cli 0.1.2, packages from before 2.0.0, so no install line names npm (the agent guide, the
 * catalog, docs/commands.md, the agent prompt) until this is set. Set it to a release's version once registries.yml has
 * published it and `npm view rightnow-cli version` reads it: that release's own texts name no npm line, the next do.
 */
export const NPM_LIVE_FROM: string | null = null;

/** Whether npm is a channel of `version`: npm serves ours from a version at or below it. */
export function npmChannel(version: string, liveFrom: string | null = NPM_LIVE_FROM): boolean {
  if (liveFrom === null) return false;
  const a = version.split(".").map(Number);
  const b = liveFrom.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}
export const PYPI_PACKAGE: string | null = "rightnow-cli";
/**
 * The first version of ours PyPI carries, or null while it carries none. PyPI's rightnow-cli holds an older project's
 * 1.0.0, and pip, pipx and uv take the highest version, so the catalog prints a PyPI line only for a version at or above
 * this one, and never below 2.0.0 (the first version registries.yml publishes). Set it to that release's version once
 * the first upload is on PyPI and its attestation has been read.
 */
export const PYPI_LIVE_FROM: string | null = null;

/** The public source of the CLI, which every package names as its repository and home page. */
export const SOURCE_URL = "https://github.com/RightNow-AI/rightnow";

/** What the CLI does, in the one sentence the npm and PyPI listings show. */
export const DESCRIPTION =
  "The rightnow command: check, order and deploy a RightNow optimization of your model, and serve its kit on your own GPUs.";
