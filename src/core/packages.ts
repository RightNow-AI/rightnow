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
