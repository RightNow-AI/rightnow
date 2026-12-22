/**
 * What lets `latest` move (scripts/sign-and-ship.ts): npm serves every package of the version. A buyer's four doors (npm,
 * PyPI, the download host, the website) then change together, after the person's passkey, never before it.
 *
 * The step that holds the upload key waits here, inside the release line's one Windows Hello, so no second Hello is
 * needed. It holds the key only while the line that started it runs: the line's process gone, or the wait too long,
 * ends the wait with an error, and `latest` stays where it was.
 */
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE, npmChannel } from "../src/core/packages.ts";
import { TARGETS } from "./targets.ts";

/** Every npm package of a release: the seven platform packages, then the two commands. */
export function npmPackages(): string[] {
  return [...Object.keys(TARGETS).map((p) => `${NPM_PACKAGE}-${p}`), NPM_PACKAGE, NPM_PLAIN_PACKAGE];
}

export type NpmWait = {
  status: (url: string) => Promise<number>;
  /** Whether the release line that started this step still runs. */
  alive: () => boolean;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  say: (line: string) => void;
};
/** The file the key step writes, under the release worktree, when its upload is done and it waits for npm. */
export const HOLDING = "tmp/release-holding";
export const NPM_POLL_MS = 15_000;
export const NPM_WAIT_MS = 3 * 60 * 60_000;

/** The process id the line gives its key step (release.ts), or null when it is missing or not a process id. */
export function linePid(value: string | undefined): number | null {
  return value !== undefined && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : null;
}

export function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
}

/** Returns once npm serves every package of `version`. A version npm does not carry returns at once. */
export async function untilNpmServes(version: string, w: NpmWait): Promise<void> {
  if (!npmChannel(version)) return;
  const end = w.now() + NPM_WAIT_MS;
  let left = npmPackages();
  w.say(`latest moves when npm serves all ${left.length} packages of ${version}. Leave this window open.`);
  for (;;) {
    if (!w.alive()) throw new Error("the release line stopped: latest stays");
    const seen = await Promise.all(left.map((n) => w.status(`https://registry.npmjs.org/${n.replace("/", "%2f")}/${version}`).catch(() => 0)));
    left = left.filter((_, i) => seen[i] !== 200);
    if (left.length === 0) return;
    if (w.now() >= end) throw new Error(`npm did not serve ${left.join(", ")} at ${version} in ${NPM_WAIT_MS / 3_600_000} hours: latest stays`);
    await w.sleep(NPM_POLL_MS);
  }
}
