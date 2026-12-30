import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "./core/version.ts";
import type { Command } from "./commands.ts";
import type { Result } from "./core/output.ts";

/**
 * That a newer rightnow is out. RightNow's list of what can start names the newest release (`cli_newest`), and the free check
 * does too, so nothing is asked for it and nothing of this computer is sent. Only three plain numbers count, and only where
 * they are higher than this version's: anything else is no word at all. It is said below a check or the list, once the answer
 * stands. It never changes that answer, stops nothing and updates nothing.
 */
export const RELEASE = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
let newest: string | null = null;
const later = (a: readonly number[], b: readonly number[]): boolean => { const i = a.findIndex((n, at) => n !== b[at]); return i >= 0 && a[i]! > b[i]!; };

/** The release that is out and newer than `mine`, or null. */
export function newerThan(said: unknown, mine: string = VERSION): string | null {
  const out = typeof said === "string" ? RELEASE.exec(said) : null, here = RELEASE.exec(mine.split("-")[0]!);
  return out && here && later(out.slice(1).map(Number), here.slice(1).map(Number)) ? out[0] : null;
}

/** The release build carries just the opening news from each note. Source runs read the same files. */
type Release = { version: string; says: string };
declare const BUNDLED_CHANGES: string | undefined;
export function releaseNotes(): Release[] {
  if (typeof BUNDLED_CHANGES !== "undefined") return JSON.parse(BUNDLED_CHANGES);
  const dir = join(import.meta.dir, "..", "release-notes");
  return readdirSync(dir).filter(file => file.endsWith(".md")).map(file => file.slice(0, -3))
    .filter(version => RELEASE.test(version))
    .sort((a, b) => newerThan(a, b) ? -1 : newerThan(b, a) ? 1 : 0).slice(0, 10)
    .map(version => {
      const intro = readFileSync(join(dir, version + ".md"), "utf8").trim().split(/\r?\n\s*\r?\n/, 1)[0]!;
      const says = intro.replace(/^.*?\bNew since [\d.]+:\s*/s, "").replaceAll("`", "").replace(/\s+/g, " ").trim();
      return { version, says };
    });
}

/** Never attribute another release's changes to a version the service named. */
export const upgradeNote = (notes = releaseNotes()): Release | undefined =>
  notes.find(note => newest === null ? newerThan(note.version) !== null : note.version === newest);
/** What an answer of RightNow says of it. One that says nothing leaves what the last one said. */
export const noteNewest = (body: unknown): void => { const said = (body as { cli_newest?: unknown } | null | undefined)?.cli_newest; if (said !== undefined) newest = newerThan(said); };
export const forgetNewest = (): void => void (newest = null);

export const HOW = "rightnow upgrade";
/** Whether an answer of RightNow in this very program named a release that is newer than this one. */
export const newerKnown = (): boolean => newest !== null;
export const newestHint = (): string | null => newest;
/** The line below an answer, or null where no answer of this program's named a newer release. It asks nobody. */
export const newerLine = (): string | null => (newest === null ? null : `A newer rightnow is out (${newest}). To update: ${HOW}`);
/** The same optional news for a structured answer. */
export const newerVersion = () => newest === null ? {} : { newer_version: { version: newest, says: `rightnow ${newest} is out. This answer stands as it is. Tell the person once, and update only with their yes. Not while an order runs on this computer: first let it end. The steps: ${HOW}` } };
/** A command whose answer names a newer release below what it says. */
export const saysNewer = (c: Command): Command => (!["check", "catalog"].includes(c.words.join(" ")) ? c : { ...c, async run(p, io) {
  const r: Result = await c.run(p, io);
  return newest === null || (r.exit !== undefined && r.exit !== "ok") ? r : { ...r,
    data: { ...(r.data as object), ...newerVersion() },
    tail: [...(r.tail ?? []), newerLine()!, "If an order runs on this computer, let it end first."] };
} });
