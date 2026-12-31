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
/** How a person gets the program with npm: one spelling, in every guide, page and README. */
export const NPM_GET = `npm install -g ${NPM_PLAIN_PACKAGE}`;
/** Said beside that line. There npm's own starter looks for a node that the Linux does not have, so no word of ours is reached after it. */
export const NPM_IN_WSL = "In Linux inside Windows (WSL), use the Linux line above. The `npm` there can be Windows' own: it installs for Windows, and `rightnow` then says `node: not found`.";
/**
 * How the computer that somebody lends gets it. A fresh server has no Node, npm or pip, so the installer's own line: it asks
 * for no root. It puts the program into ~/.local/bin, which such a server has on no PATH, so the first call names it whole.
 * Where another program has that name there, the installer leaves it alone, puts ours elsewhere and names the path.
 */
export const LENT_GET = "curl -fsSL https://www.rightnowai.co/cli/install.sh | sh", LENT_AT = "~/.local/bin/rightnow", LENT_ELSE = "If the installer names another path, type that one.";
export const LENT_CONNECT = `${LENT_GET} -s -- --connect`;
/** What is typed on that computer, in this order: rightnow may not be there yet, so the line that gets it stands first. */
export const linesThere = (...words: readonly string[]): readonly [string, string] => [LENT_GET, [LENT_AT, ...words].join(" ")];
/** The line that gets a model onto the computer where it is typed: one spelling, at the exact commit where one is fixed. */
export const hfLine = (repo: string, revision?: string | null, hf = "hf"): string => `${hf} download ${repo}${revision ? ` --revision ${revision}` : ""}`;
/**
 * The same for the computer that somebody lends, typed there once rightnow connect runs. A fresh server has no `hf` and no pip. It
 * has the Python that rightnow connect laid, with Hugging Face's own command in it, else the person's own. The website prints this
 * very line. -I: a file of the same name in the current folder is not started in its place.
 */
export const hfThere = (repo: string, revision?: string | null): string =>
  hfLine(repo, revision, '"$(ls ~/.rightnow/python/*/python/bin/python3 2>/dev/null | tail -n 1 | grep . || echo python3)" -I -m huggingface_hub.cli.hf');
/**
 * The first version of ours npm serves under NPM_PLAIN_PACKAGE, or null while it serves none. The install lines (the agent
 * guide, the catalog, docs/commands.md, the agent prompt) name npm from the version after it: it is set once
 * `npm view rightnow-cli version` reads that release, so that release's own texts name no npm line and the next do.
 * 2.6.16 is the first: published on 2026-12-16 from its signed files, all nine packages byte for byte the checked
 * tarballs, read back with npm view and installed on seven systems by smoke-release.yml.
 */
export const NPM_LIVE_FROM: string | null = "2.6.16";

/** Release versions have three numeric parts. Compare them in order so 2.10 follows 2.9. */
export function atLeast(version: string, liveFrom: string): boolean {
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

/** Name the genuine packages without adding any install commands to an agent's instructions. Empty where npm does not serve this version: the install lines beside it are then the only ones, and nothing is said of a package. */
export function packageNames(packages: { npm: string; npm_scoped: string; pypi: string | null }, npmLive: boolean): string {
  if (!npmLive) return "";
  const npm = `${packages.npm} on npm (the same as ${packages.npm_scoped})`;
  return packages.pypi ? `The CLI's only packages are ${npm} and ${packages.pypi} on PyPI.` : `The CLI's only package is ${npm}.`;
}

/** The public source of the CLI, which every package names as its repository (the home page is DOCS_URL). */
export const SOURCE_URL = "https://github.com/RightNow-AI/rightnow";

/** The first sentence that npm, PyPI, the public README and GitHub say about the CLI: one sentence, the same everywhere. */
export const FIRST_SENTENCE =
  "Optimize any AI model on any chip, down to the GPU kernel, from your coding agent: the RightNow command line and MCP server.";

/**
 * What the CLI is for, in the words the npm and PyPI listings show: the one product as RightNow's site says it, with no
 * price, gain, model or card name.
 */
export const DESCRIPTION =
  `${FIRST_SENTENCE} Our engine generates kernels for your model, every version is measured beside the stock engine, and the compiled kit is yours to keep, for ever.`;

/** The listings' keywords, the same on npm and PyPI: plain words of what the CLI is for, never a model or a card. */
export const KEYWORDS = ["rightnow", "optimization", "model-optimization", "hugging-face", "gpu", "gpu-kernels", "llm", "cli", "mcp", "coding-agent"] as const;

/** The CLI's docs page on RightNow's site: the listings' home page and the README's first link. */
export const DOCS_URL = "https://www.rightnowai.co/docs/optimizations/cli";
/** The guide to one recorded call, for a person and for their coding agent. */
export const RECORD_GUIDE = "https://www.rightnowai.co/docs/optimizations/record-a-call";

/**
 * The variables Bun reads from the environment before rightnow's own code starts. The release binary carries the Bun
 * runtime, and no compile flag turns these off (scripts/targets.ts): a preload BUN_OPTIONS names runs inside rightnow,
 * one that is not there stops every command, --version included, and BUN_BE_BUN starts the binary as Bun itself. The
 * installers and the npm launcher start the binary without them, and doctor names the ones set where it runs.
 */
export const BUN_RUNTIME_ENV = ["BUN_OPTIONS", "BUN_BE_BUN"] as const;
