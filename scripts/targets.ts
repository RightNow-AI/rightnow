import { VERSION } from "../src/core/version.ts";
import { releaseNotes } from "../src/newer.ts";
import { OPENING } from "../src/opening.ts";

import { TARGETS } from "../src/core/platform-targets.ts";
export { TARGETS };

// Sign and notarize the Mac programs before signing the release.
// Set to true once sign-mac.ts --try succeeds with the real certificate.
// The public smoke turns with it: its macos job (public/.github/workflows/smoke-release.yml) then starts the arm64
// program on macos-15 and the x64 one on macos-15-intel. tests/release-signer.test.ts holds the two together.
export const MAC_SIGNED = false;

/**
 * The flags every release binary is compiled with (build.ts), after `bun build --compile`. A compiled Bun binary loads
 * .env, bunfig.toml, tsconfig.json and package.json from the folder it runs in unless told not to: a customer's project
 * folder could then set RIGHTNOW_* names (the API address among them). The release binary reads no file it was not asked to.
 */
export const COMPILE_FLAGS: readonly string[] = Object.freeze([
  "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", "--no-compile-autoload-tsconfig", "--no-compile-autoload-package-json",
  "--minify", "--sourcemap=none",
  "--define", "BUNDLED_CHANGES=" + JSON.stringify(JSON.stringify(releaseNotes())),
  // The outermost functions are compiled at the build (Bun ties that to its own exact version, and build.ts holds the
  // runtime to this one), so a start reads less. Depth 0 alone: each deeper level adds megabytes to every download. The
  // JavaScript stays in the file beside it and stays what the scan reads. ESM, because src/main.ts waits at its top level.
  "--bytecode", "--bytecode-depth=0", "--format=esm",
]);

/**
 * Leaves the road that is closed (src/own) out of what a release carries, for as long as src/opening.ts opens
 * nothing: src/own/road.ts reads this name. That one line puts the road into the next build by itself.
 */
export const CLOSED_ROAD: readonly string[] = Object.freeze(["--define", "OWN_ROAD_LEFT_OUT=true"]);
export const ROAD_FLAGS: readonly string[] = OPENING === null ? CLOSED_ROAD : Object.freeze([]);

/**
 * What no compile flag covers (Bun 1.4.2): the variables Bun reads from the environment before the binary's own code
 * starts. A stray preload in BUN_OPTIONS stops every command, --version included, and BUN_BE_BUN starts the binary as
 * Bun. install.sh, install.ps1 and the npm launcher (scripts/npm/launcher.cjs) start the binary without them, and doctor
 * names the ones set where it runs.
 */
export { BUN_RUNTIME_ENV } from "../src/core/packages.ts";

/**
 * The agent guide a release lists in SHA256SUMS (from 2.1.1): the same bytes the binaries carry (src/agent/text.ts
 * WEB_GUIDE), so the signed list names the hash `rightnow guide --check` compares the site's copy with. A release before
 * 2.1.1 does not list it.
 */
export const GUIDE_FILE = "agent-guide.md";

/**
 * The bill of materials a release lists in SHA256SUMS (from 2.6.17, scripts/sbom.ts): CycloneDX 1.6 JSON, written from
 * the release's own binaries, the Bun notices and bun.lock. A release before 2.6.17 does not list it.
 */
export const BOM_FILE = "rightnow-cli.cdx.json";

/**
 * The two installers a release lists in SHA256SUMS (from 2.6.26), byte for byte scripts/install.sh and install.ps1. They
 * are served by the website and carry the key they check with, so until then no signature said which bytes are ours: now
 * anyone can hold the served ones to the signed list. A release lists both or, before 2.6.26, neither.
 */
export const INSTALLER_FILES: readonly string[] = ["install.sh", "install.ps1"];
/**
 * Two more files of this repository that a release lists from 2.6.27: what checks its packages, and the launcher that npm's
 * package starts. The reader that watches npm and PyPI from outside GitHub takes both out of the version's tag, and a tag
 * is moved by anyone who may push: the signed list says which bytes are ours. A release lists both or neither.
 */
export const TOOL_FILES: readonly string[] = ["verify-packages.py", "launcher.cjs"];
/**
 * What a release says of runs on a customer's own computer, listed from 2.6.33: the measuring program by its number and its
 * digest, the ids of the keys whose work it takes, and the kinds of computer that such a run goes to its end on.
 * RightNow takes its own rows out of this file of a signed release, so that no list there names a computer that the program
 * does not.
 */
export const ROAD_FILES: readonly string[] = ["own-program.json"];
/** Where such a file lies in this repository, under scripts/. */
export const placeOf = (file: string): string => (file === "launcher.cjs" ? "npm/launcher.cjs" : file);

export const binaryName = (platform: string): string => `rightnow-${platform}${platform.startsWith("windows") ? ".exe" : ""}`;
/**
 * Every program has a packed twin (scripts/packed.ts). Signing the Mac programs after the build replaces their twins too.
 */
export const packedName = (file: string): string => `${file}.gz`;
export const PACKED: readonly string[] = Object.keys(TARGETS).map(binaryName);
export const PACKED_FILES: readonly string[] = PACKED.map(packedName);
/** Every file a build's SHA256SUMS lists, in the order the origin check is given them. */
export const RELEASE_NAMES: readonly string[] = [...Object.keys(TARGETS).map(binaryName), "THIRD-PARTY-NOTICES.txt", GUIDE_FILE, BOM_FILE, ...INSTALLER_FILES, ...TOOL_FILES, ...ROAD_FILES, ...PACKED_FILES];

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
