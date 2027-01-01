import { createHash, type Hash } from "node:crypto";
import { chmodSync, closeSync, constants, existsSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, statSync, writeFileSync, writeSync, type Stats } from "node:fs";
import { open as openAsync } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { answeredNo, causeOf, isLoopback, retryAfterS, upgradeAdvice, USER_AGENT } from "../api/client.ts";
import { sleep } from "../core/clock.ts";
import { CliError, forRun, localWriteReason, usage, windowsNameTooLong, writeLast } from "../core/errors.ts";
import { noKey } from "../core/read-workspace.ts";
import { pathArg } from "../core/files.ts";
import { throughProxy } from "../core/network-env.ts";
import { AGENT_SAYS_MS } from "../core/agent-wait.ts";
import { event, nextLine, nextStep, shellQuote, type Io } from "../core/output.ts";
import { typedHere } from "../core/screen.ts";
import { liveLine, motionOn, STDERR, type LiveLine, type LiveTerminal, type Ticker } from "../core/live.ts";
import { GB } from "../core/size.ts";
import { marks } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { deviceLabel, halfNamed, withoutLine, writtenAlike } from "../gpu-spelling.ts";
import { besideRenewal } from "../renew.ts";
import { authed, isKitKey, type Session } from "../auth/session.ts";
import { ownerOnlyFolder, ownerOnlyProfilePath, withOneUser } from "../auth/store.ts";
import { verifyManifest, KIT_KEYS } from "./keys.ts";
import { ID, isStepList, MANIFEST_STEP, readList, type AnyManifest, type Manifest } from "./manifest.ts";
import { closeKit, openKitFolders, whileOpen } from "./readonly.ts";
import { foldersAboveSafe, onlyMine, pullFolderUnsafe, SELF, type Owner } from "./owner.ts";
import { PULL_LINK_HOST, PullLink } from "./pull-link.ts";
import { reportPullRefusal } from "./report.ts";
import type { StartSystem } from "./deploy-start.ts";
import { diskError, unpack, writeAll, type Unpacked } from "./tar.ts";
import { readOwn } from "./step.ts";
import { checkWindowsPullLocation, prepareWindowsPullFolder } from "./windows-folder.ts";

/**
 * `rightnow kit pull`: fetch a paid kit's signed list, check the signature against a pinned key BEFORE anything is
 * downloaded, download the archive (resuming a broken download with Range), check its sha256, unpack it safely into a
 * fresh folder, then move the folder into place in one rename. The archive's `url` gets no token: it is signed, and the
 * CLI checks its HTTPS host against ARCHIVE_HOSTS. This checks the host, not a specific storage bucket. An answer that
 * carries a `pull_link` names the same archive under RightNow's own name: that one address gets the link's short-lived
 * token (pull-link.ts), and no other request ever does. The signed list and the archive digest identify the expected
 * contents, whichever address brought them.
 */

export const MANIFEST_FILE = ".rightnow-manifest.json";
export const SIGNATURE_FILE = ".rightnow-signature.json";

/**
 * The lines that let other users of this machine read a kit that is in place already, when it or the folder it stands in is
 * this user's alone: a pull with --shared never changes a kit it finds. Empty when others read it, and on Windows, where
 * one line does not do it.
 */
export function shareLines(kitDir: string): string[] {
  if (process.platform === "win32") return [];
  const home = dirname(kitDir);
  const closed = (path: string) => (statSync(path).mode & 0o005) !== 0o005;
  return [...(closed(home) ? [`chmod a+rx ${shellQuote(home)}`] : []), ...(closed(kitDir) ? [`chmod -R a+rX ${shellQuote(kitDir)}`] : [])];
}

/**
 * Is `name` (a signed list's GPU, as "NVIDIA B200", "NVIDIA H100 80GB HBM3" or "AMD Instinct MI355X") the GPU type
 * `kind` (as --gpu names it: b200, h100, a100-80gb, mi355x)? The rule --gpu here reads a device's name by: every part of
 * the kind (a100-80gb reads a100 and 80gb) is a whole word of the name, case aside. A kind is never a part of a word: b20
 * is not b200, and b200 is not gb200. What the name adds (a maker, a memory size, a form) does not count against it.
 * A kind that is typed as one word (rtx4090) is held against the same name by the spellings that --gpu takes.
 */
export function gpuNamed(name: string, kind: string): boolean {
  const words = new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== ""));
  const parts = kind.toLowerCase().split(/[_-]+/).filter((w) => w !== "");
  return (parts.length > 0 && parts.every((w) => words.has(w))) || wholeName(name, kind);
}
/** Whether the typed word is that whole name in one of the spellings that --gpu takes: only the maker and its line of products in front may be left out. */
function wholeName(name: string, kind: string): boolean {
  const label = deviceLabel(name).replaceAll("_", "-"), asked = kind.trim().toLowerCase();
  return label !== "" && asked !== "" && !halfNamed(asked) &&
    writtenAlike(asked, [name, label, ...withoutLine(label.replace(/-gpu$/, "")).slice(0, 1)]).length > 0;
}
/** What --gpu here stands for: this computer's GPU as --gpu names it, and the whole name that its driver gives. */
export interface GpuHere { kind: string; name: string }
/**
 * Whether a kit for the GPU `name` can only be the one that --gpu asked for. A name that says more than was typed can be a sister
 * card's, so it has to be the same whole.
 */
export const kitForGpu = (name: string, asked: string, here?: GpuHere): boolean =>
  wholeName(name, here?.kind ?? asked) || (here !== undefined && deviceLabel(name) === deviceLabel(here.name));
/** Whether it can be that one at all. It rules a kit out and confirms none: RightNow knows the type that the run was ordered for. */
const mayBeForGpu = (name: string, asked: string, here?: GpuHere): boolean => kitForGpu(name, asked, here) || gpuNamed(name, here?.kind ?? asked);

/** A download's size as a person reads it: kB under a megabyte, then MB, then GB, one decimal. */
function sizeText(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${bytes > 0 ? Math.max(1, Math.round(bytes / 1e3)) : 0} kB`;
}

/**
 * The download's progress callback, `end`: a line still drawn on the terminal is left as it stands, and
 * `stalled`: less than 1 KiB arrived in 60 seconds. `waiting`: the download host asked for a pause.
 */
export type DownloadProgress = ((done: number, total: number) => void) & { end(): void; stalled(): void; waiting(until: string): void; access?(note: string): void };

/** The speed is that of the last ten seconds, counted anew each second, so that its number can be read. */
const SPEED_OVER_MS = 10_000, SPEED_EACH_MS = 1_000, SAMPLE_MS = 250;
/** How long the bytes have to come before their speed says when it is done, and the longest that is worth saying. */
const LEFT_AFTER_MS = 5_000, LEFT_MAX_S = 100 * 3_600;
/** The speed of a download from when its bytes came. What lay here before the first call was never fetched, so it counts for nothing. */
function speedOf(now: () => number) {
  let seen: { at: number; done: number }[] = [], counted = -Infinity, rate: number | null = null;
  const reset = (): void => { seen = []; counted = -Infinity; rate = null; };
  return {
    reset,
    add(done: number): void {
      const at = now(), last = seen.at(-1);
      // Fewer bytes than before: this try began again.
      if (last && done < last.done) reset();
      // The first one stays as it is: the speed is counted from it.
      if (seen.length > 1 && at - seen.at(-2)!.at < SAMPLE_MS) seen[seen.length - 1] = { at, done };
      else seen.push({ at, done });
    },
    /** Bytes a second, or null while nothing comes or too little time went by. */
    rate(): number | null {
      const at = now();
      if (at - counted < SPEED_EACH_MS) return rate;
      while (seen.length > 1 && at - seen[0]!.at > SPEED_OVER_MS) seen.shift();
      const first = seen[0], last = seen.at(-1), ms = first ? at - first.at : 0;
      if (ms < SPEED_EACH_MS) return rate;
      counted = at;
      return (rate = last!.done > first!.done ? (last!.done - first!.done) / (ms / 1_000) : null);
    },
    /** Seconds until `rest` bytes are here, or null while the speed is too young to say it. */
    left(rest: number): number | null {
      const by = this.rate(), s = by !== null && now() - seen[0]!.at >= LEFT_AFTER_MS ? rest / by : Infinity;
      return s <= LEFT_MAX_S ? s : null;
    },
  };
}
/** Seconds as a person reads them ahead: steps of 5 s, then whole minutes, then whole hours. */
const leftWords = (s: number): string => `~${s <= 55 ? `${Math.max(5, Math.ceil(s / 5) * 5)} s` : s < 5_400 ? `${Math.ceil(s / 60)} min` : `${Math.round(s / 3_600)} h`} left`;

/**
 * A download's progress for `io`: one {event:"download", percent} each 10% (under --json on stderr, over MCP a progress
 * notification). A person reads one line on stderr. On a terminal it moves (core/live.ts): how much is here, how long it still
 * takes and how fast it comes, the last ones left out first where the window is narrow. It ends as a line that stays, and `end`
 * leaves one that is still open as it stands. In a pipe and for an agent it is written when the download starts, and in
 * a long one again every four minutes, with no escape code.
 */
export function downloadEvents(io: Io, term: LiveTerminal = STDERR, o: { env?: Record<string, string | undefined>; ticker?: Ticker; now?: () => number } = {}): DownloadProgress {
  let shown = -1;
  // The stalls of this download so far: each stall event counts them, so each is one of its own.
  let stalls = 0;
  let told = false, line: LiveLine | null = null, here = 0, all = 0, wrote = 0;
  const env = o.env ?? process.env, now = o.now ?? (() => performance.now()), speed = speedOf(now);
  const parts = (): string[] => [`Downloading the kit${all > 0 ? `  ${Math.min(100, Math.floor((here / all) * 100))}%` : ""}`, all > 0 ? `${sizeText(here)} of ${sizeText(all)}` : sizeText(here)];
  const moving = (sign: string): string => {
    const rate = speed.rate(), left = all > here ? speed.left(all - here) : null, says = [`${sign} ${parts()[0]}`, parts()[1]!, ...(left === null ? [] : [leftWords(left)]), ...(rate === null ? [] : [`${sizeText(rate)}/s`])];
    // Half of a number is another number, so each part stands whole or not at all.
    for (const width = term.columns(); width !== undefined && says.length > 1 && Bun.stringWidth(says.join("  ")) >= width;) says.pop();
    return says.join("  ");
  };
  /** The moving line goes, and the words that stay take its place. */
  const leave = (says: string): void => { line?.stop(); line = null; io.err(says); };
  const asItStands = (): void => { if (line) leave(`${marks(env).going} ${parts().join("  ")}`); };
  const on = (done: number, total: number) => {
    const pct = total > 0 ? Math.floor((done / total) * 10) * 10 : 0;
    if (pct !== shown) {
      shown = pct;
      event(io, { event: "download", percent: pct });
    }
    if (io.json) return;
    if (!motionOn(io, env, term)) {
      [here, all] = [done, total];
      if (told && now() - wrote < AGENT_SAYS_MS) return;
      io.err(`${marks(env).going} ${told ? parts().join("  ") : `Downloading the kit, ${sizeText(total)}`}`);
      [told, wrote] = [true, now()];
      return;
    }
    if (told && here === done && all === total) return;
    [here, all] = [done, total];
    speed.add(done);
    if (total > 0 && done >= total) {
      told = true;
      return leave(`${marks(env).done} Downloaded the kit, ${sizeText(total)}`);
    }
    told = false;
    if (!line) (line = liveLine(io, { env, term, ...(o.ticker && { ticker: o.ticker }) })).set(moving);
  };
  return Object.assign(on, {
    end: asItStands,
    access: (note: string) => { if (!io.json) io.err(note); },
    waiting: (until: string) => {
      event(io, { event: "download_wait", until_utc: until });
      if (io.json) return;
      asItStands();
      speed.reset();
      io.err(`${marks(env).wait} Waiting until ${until} to resume the kit download where it stopped.`);
    },
    stalled: () => {
      stalls++;
      event(io, { event: "download_stalled", stalls });
      if (io.json) return;
      // The line that moves goes first, and the next try has one of its own, with a speed of its own.
      asItStands();
      speed.reset();
      io.err(`${marks(env).going} The kit download stalled, so it is tried again.`);
    },
  });
}

interface KitAnswer {
  manifest: string;
  signature: string;
  key_id: string;
  url: string;
}

export interface Pulled {
  kit_dir: string;
  kit_id: string;
  run_id: string;
  files: number;
  bytes: number;
  already: boolean;
  /** Advice for another account reading a fresh copy. Never an automatic next step. */
  access_note?: string;
  /** True only when this command used a checked local copy without consulting RightNow. */
  local_only?: true;
  /** A kit folder found changed since it was pulled is moved here, and the kit is downloaded again in its place. */
  moved_aside: string | null;
  order: AnyManifest["order"];
}

/** A handoff selects one signed kit for this run. Never send the selection to the server. */
export const EXPECT_KIT_PARAM = {
  name: "expect-kit", type: "string", description: "Use only the kit ID selected on the run. If it changed, stop and review the same run again.",
} as const;

export function checkExpectedKit(id: string | undefined): void {
  if (typeof id === "string") noKey("expect-kit", id);
  if (id !== undefined && (typeof id !== "string" || id === "KIT_ID" || !ID.test(id))) {
    throw usage("--expect-kit needs the exact kit ID returned by the run.");
  }
}

/** `found` is the kit ID read in the kit's place, and where: what the run offers (its signed list) or what the folder holds. */
export const kitSelectionChanged = (expected?: string, found?: unknown, where: "run" | "folder" = "folder") => {
  const known = expected !== undefined && typeof found === "string" && ID.test(found) && found !== expected;
  return new CliError("kit_selection_changed",
    known ? (where === "run" ? `This run now offers ${found}, not ${expected}.` : `The kit in this folder is ${found}, not ${expected}.`)
      : "The selected kit could not be confirmed.", "refused",
    known ? `Nothing was started. The same command cannot work again. Review ${found} on the run page. Only with the person's yes, use its ID with --expect-kit.`
      : "Nothing was started. Check the same run in the original workspace and review its kit ID before continuing. Keep --expect-kit.",
    known ? { data: { expected_kit: expected, found_kit: found, found_in: where } } : {});
};

export interface PullOptions {
  expectKit?: string;
  /** Update checks the signed identity and time before any archive request or folder change. */
  checkUpdate?: (kit: Readonly<Pick<Manifest, "run_id" | "kit_id" | "created_utc">>, manifestSha256: string) => void;
  /** A hand-typed Start in a shared home may read the signed identity, never download, repair or report. */
  existingOnly?: boolean;
  /** Tell RightNow the closed code of a refused kit (--post). Without it a refusal stays on this machine. */
  post?: boolean;
  session: Session;
  id: string;
  dir: string;
  keys?: Readonly<Record<string, string>>;
  /**
   * Called as the bytes come; its `end`, when it has one, is called once the download stops, finished or not, and its
   * `stalled` when a silent try is dropped and another follows.
   */
  progress?: ((done: number, total: number) => void) & Partial<DownloadProgress>;
  /** A stop from outside (the MCP client cancelling the call): the download ends, and the next pull resumes it. */
  signal?: AbortSignal;
  /** Tests only: how long a try may take for its next windowBytes (60 s). */
  idleMs?: number;
  /** Tests only: the bytes that give a try another idleMs (1 KiB). */
  windowBytes?: number;
  /** Tests only: the free bytes on the disk that holds a folder, null when the machine does not say (statfs). */
  freeBytes?: (folder: string) => number | null;
  /**
   * Tests only: how long the kit answer's headers may take, and its body may go with nothing more coming (30 s), and how
   * long one address of the archive may be silent while there is another (20 s).
   */
  answerMs?: number;
  /** Tests only: the base of the wait between tries of a download (500 ms, doubled each try, at most 8 s). */
  backoffMs?: number;
  /**
   * Tests only: one write of a downloaded part to the partial file, returning the bytes it took as writeSync does. The
   * pull writes what is left again until the whole part is written.
   */
  writeChunk?: (fd: number, part: Uint8Array, offset: number) => number;
  /** Tests only: one write of a kit file's bytes as the archive is unpacked, returning the bytes it took (tar.ts writeAll). */
  unpackWrite?: (fd: number, part: Uint8Array) => number;
  /** Tests only: how the partial file is opened, "w" for a download from the start and "a" for a resume. */
  openPartial?: (path: string, flags: "w" | "a") => number;
  /**
   * Leave the kit readable by other users of this machine (folders 0755, files 0644, programs 0755; on Windows the access
   * its folder gives), as a pull before 2.6.11 did. Without it a kit is this user's alone (kitModes, ownFolder): another
   * account on a shared machine can neither read the kit's files nor its download while it is staged.
   */
  shared?: boolean;
  /**
   * `--gpu`: the GPU type whose kit was asked for. The signed list's own GPU must be that type, or nothing is downloaded:
   * RightNow serves a run's kit by its id alone today.
   */
  gpu?: string;
  /** With `--gpu here`: what was read for it. The word itself stays in `gpu`, so that a line handed on says it again. */
  gpu_here?: GpuHere;
  /** Tests only: who this process is (kit/owner.ts), as openKit takes it. */
  owner?: Owner;
  /** Tests only: the computer whose servers are looked for before a kit folder is moved. */
  system?: StartSystem;
  /** Tests only: how long a rename or a remove that another program holds up (Windows) is tried again (5 s). */
  heldMs?: number;
}

/**
 * The modes a pull gives what it writes. Private by default: the folder it makes, the staging folder, every folder and
 * file of the kit 0700 or 0600 (a program 0700, so its run permission stays), and the signed list and its signature
 * 0600. The engine reads them as this same user: kit serve, deploy --start and every kit step spawn `sh serve.sh` as the
 * user that runs the CLI (deploy --start refuses root), and the kit's serve.sh execs the engine line itself, with no
 * change of user. `shared` keeps the modes a pull gave before.
 */
export interface KitModes {
  folder: number;
  file: number;
  program: number;
}

/** `--shared`, on kit pull and on rightnow update, which pulls. */
export const SHARED_PARAM = {
  name: "shared",
  type: "boolean" as const,
  description: "Ask before allowing other local users or containers to read the kit. Only its owner can verify or serve it. For a service, pull as its account. Without it only this user can open the kit: folders 0700 and files 0600, or this user's own rights on Windows.",
};

/**
 * A folder of the pull made this user's alone on Windows, where a mode means nothing (auth/store.ts ownerOnlyFolder, the
 * sign-in folder's own access list), or kit_not_private: nothing of a kit lands where other users may read it. Elsewhere
 * the modes do it, and this passes. Only for a folder the pull made, or its own: a new list reaches all a folder holds.
 */
function ownFolder(folder: string): void {
  if (ownerOnlyFolder(folder)) return;
  throw new CliError("kit_not_private", "The kit's folder could not be made this user's alone, so the kit was not downloaded.", "machine",
    "Pull it into a folder on this computer's own disk with --dir. Pass --shared only when the person says other users of this computer may read the kit.");
}

/** Windows' own folder for a download until it is whole: `.kit-<id>.part` in the folder the kit goes to. */
const partFolder = (dir: string, kitId: string) => join(dir, `.kit-${kitId}.part`);

/**
 * The download's name, keyed by the archive's signed sha256: a file left under the kit's name by another archive, or put
 * there by another account, is never resumed, nor reported to RightNow as this kit's archive.
 */
const partialName = (kitId: string, sha256: string) => `.kit-${kitId}.${sha256.slice(0, 16)}.tar.partial`;

/** The longest path Windows' access list tool (icacls) reads: MAX_PATH, 260, less its end mark. */
const WINDOWS_PATH_MAX = 259;

/** A download of kit `kitId` this CLI makes: keyed by an archive's sha256, or with no key, as rightnow 2.6.14 and older named it. */
const isPartial = (name: string, kitId: string): boolean =>
  name === `.kit-${kitId}.tar.partial` || (name.startsWith(`.kit-${kitId}.`) && /^[0-9a-f]{16}\.tar\.partial$/.test(name.slice(`.kit-${kitId}.`.length)));

/**
 * Where the download is kept until it is whole, so the next pull resumes it: the folder itself, its file this user's alone
 * by its mode. On Windows a private folder of its own, since the folder may be one other users read.
 */
function downloadFolder(dir: string, kitId: string, partial: string, shared: boolean, owner: Owner): string {
  if (process.platform !== "win32") return dir;
  if (shared) {
    // A download a pull without --shared kept in its own folder resumes here: others of this machine may read it now.
    const theirs = join(partFolder(dir, kitId), partial);
    if (keptOwn(theirs, owner) > 0 && keptOwn(join(dir, partial), owner) === 0) {
      try {
        renameSync(theirs, join(dir, partial));
      } catch {
        // left where it is: this pull downloads from the start, and the kit's next pull in place removes it
      }
    }
    return dir;
  }
  const own = partFolder(dir, kitId);
  mkdirSync(own, { recursive: true });
  // A link someone left under that name would send the new access list, and the kit, to the folder it names.
  if (lstatSync(own).isSymbolicLink()) throw new CliError("kit_folder_unsafe", `${own} is a link, so the kit was not downloaded.`, "refused", "Remove that link, then run the same kit pull again.");
  // Its new access list reaches what it holds, and a file's list is the same under every name it has: a folder made
  // before this pull may hold nothing but this kit's own download, so no second name of another file loses its access.
  for (const name of readdirSync(own)) {
    const path = join(own, name);
    if (!isPartial(name, kitId) || !plainOwn(lstatSync(path), owner)) throw partialUnsafe(path);
    // Another archive's download of this kit, or one an older rightnow kept: never resumed here, so it goes.
    if (name !== partial) rmSync(path, { force: true });
  }
  ownFolder(own);
  // A download a pull with --shared kept beside the kit resumes here. Copied into a new file of this folder once it is
  // this user's alone, never moved: a moved file keeps the access it had.
  const theirs = join(dir, partial);
  if (keptOwn(theirs, owner) > 0 && keptOwn(join(own, partial), owner) === 0) adoptCopy(theirs, join(own, partial), owner);
  return own;
}

/** The bytes of a plain file of this user's alone at `path`: 0 when nothing is there, -1 when something else is. */
function keptOwn(path: string, owner: Owner): number {
  try {
    const st = lstatSync(path);
    return plainOwn(st, owner) ? st.size : -1;
  } catch {
    return 0;
  }
}

/**
 * A download kept under the other layout's name (with or without --shared, on Windows), copied into `to`, a new file
 * this pull makes, then removed where it was. Best effort: anything that fails leaves `to` out, and the pull downloads
 * from the start. `to` is nothing, or an empty file of this user's (keptOwn 0). Only the file opened is checked: a name
 * another account swaps after a check (a second name of another file, a link) is never copied, nor removed.
 */
export function adoptCopy(from: string, to: string, owner: Owner): void {
  let src: number | null = null;
  let dst: number | null = null;
  let copied = false;
  try {
    rmSync(to, { force: true });
    const named = lstatSync(from);
    src = openSync(from, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(src);
    if (!plainOwn(named, owner) || !plainOwn(opened, owner) || opened.ino !== named.ino || opened.dev !== named.dev) throw new Error("not this user's download");
    dst = openSync(to, "wx", 0o600);
    const part = Buffer.allocUnsafe(1 << 20);
    for (let n = readSync(src, part, 0, part.length, null); n > 0; n = readSync(src, part, 0, part.length, null)) writeAll(dst, part.subarray(0, n));
    copied = true;
  } catch {
    // a full disk, a file another program holds: the pull downloads from the start
  } finally {
    if (src !== null) closeSync(src);
    if (dst !== null) closeSync(dst);
  }
  try {
    rmSync(copied ? from : to, { force: true });
  } catch {
    // swept by the kit's next pull in place
  }
}

export const kitModes = (shared = false): KitModes => (shared ? { folder: 0o755, file: 0o644, program: 0o755 } : { folder: 0o700, file: 0o600, program: 0o700 });

/**
 * Where the API's signed kit links may point, each matched exactly: the storage host they point at today (V4 signed URLs
 * that live 600 s), and RightNow's own name in front of it, so a buyer's firewall rule names a host of ours and
 * outlives a storage move. Both stay for at least one release, so kits already delivered and older CLIs keep pulling.
 * The kit's files are checked against its signed list whichever host serves them.
 */
export const ARCHIVE_HOSTS: readonly string[] = ["storage.googleapis.com", PULL_LINK_HOST];

/**
 * The kit archive's address: HTTPS on RightNow's kit storage host, or, for a self-test against an API on this machine,
 * plain HTTP on this machine. Anything else is refused before a byte is fetched.
 */
export function archiveUrl(raw: string, base: string, runId: string): URL {
  const refused = () => new CliError("kit_url_refused", "The kit's download address is not RightNow's kit storage over HTTPS, so nothing was downloaded.", "refused",
    writeLast("Nothing was downloaded. Run the same kit pull again. If it repeats, update rightnow with its installer.", runId));
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw refused();
  }
  const local = isLoopback(new URL(base).hostname) && u.protocol === "http:" && isLoopback(u.hostname);
  const storage = u.protocol === "https:" && ARCHIVE_HOSTS.includes(u.hostname) && u.port === "";
  if (u.username || u.password || !(local || storage)) throw refused();
  return u;
}

/**
 * A file's sha256, read through node:fs in parts of 1 MB. Never through Bun.file: on Windows it cannot open a path of 260
 * characters or more, which node:fs writes and reads, so a kit in a deep --dir would download, then fail every check.
 */
export async function sha256File(path: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const h = createHash("sha256");
  const f = await openAsync(path, "r");
  try {
    const part = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      signal?.throwIfAborted();
      const { bytesRead } = await f.read(part, 0, part.length, null);
      if (bytesRead === 0) break;
      h.update(part.subarray(0, bytesRead));
    }
  } finally {
    await f.close();
  }
  return h.digest("hex");
}

const pullStopped = (kept = -1) => new CliError("kit_pull_stopped", "The kit download was stopped before it finished.", "failed",
  kept === 0 ? "Nothing was downloaded. Run the same command again." :
    `${kept > 0 ? `${sizeText(kept)} of the download is kept.` : "Any bytes already downloaded are kept."} Run the same command to resume.`);

/** The archive downloaded whole to `partial`, from the places an answer names, and its sha256. */
async function download(places: Places, again: () => Promise<Places>, partial: string, total: number, o: PullOptions): Promise<string> {
  try {
    return await fromPlaces(places, again, partial, total, o);
  } finally {
    // A progress line still drawn on a terminal gets its newline before anything else is printed (an error included).
    o.progress?.end?.();
  }
}

/**
 * A write this machine refused during the download, as local_write (never reported to RightNow): a full disk says what
 * is kept in the folder the kit goes to and that the next pull resumes from it, and a folder this user cannot write says
 * which. The partial file stays, for that resume. Any other error is returned as it is.
 */
function downloadRefused(e: unknown, partial: string, have: number, total: number): unknown {
  const reason = localWriteReason(e);
  if (reason === null) return e;
  const folder = dirname(partial);
  if (reason === "not_writable") {
    return new CliError("local_write", "This user cannot write the kit's download folder.", "machine", `Choose a folder this user can write, or make ${folder} writable, then run the same command again.`, { data: { reason } });
  }
  const hint = have > 0
    ? `${sizeText(have)} of ${sizeText(total)} is kept in ${folder}, and the next pull resumes from it. Free disk space there (${sizeText(total - have)} still to come, and room to unpack it), then run the same command again.`
    : `Free disk space in ${folder} (${sizeText(total)} to download, and room to unpack it), then run the same command again.`;
  return new CliError("local_write", "The disk filled up during the kit download.", "machine", hint, { data: { reason } });
}

/**
 * The bytes a user may still write, from what statfs says of a disk: null when it says nothing to go by. root writes the
 * blocks kept back for it too (bfree), any other user only bavail. A file system that reports no size (blocks 0), or no
 * byte free at all, is not taken at its word: some mounts say so while they still take files, and a disk that is truly
 * full refuses the download's first write, in words of its own.
 */
export function freeOf(s: { blocks: number | bigint; bavail: number | bigint; bfree: number | bigint; bsize: number | bigint }, root: boolean): number | null {
  if (Number(s.blocks) === 0) return null;
  const n = Number(root ? s.bfree : s.bavail) * Number(s.bsize);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The bytes this user may still write on the disk that holds `folder`: null when the machine does not say. */
function freeOn(folder: string): number | null {
  try {
    return freeOf(statfsSync(folder), process.getuid?.() === 0);
  } catch {
    return null;
  }
}

/**
 * Room on this disk for the kit, read before a byte downloads: what is still to download (`rest`) and the kit unpacked
 * beside it (`kitBytes`), since the checked download stays until the kit is in place. Too little is local_write
 * disk_full, never reported, with what it needs and what is free. A disk that does not say passes.
 */
function roomFor(folder: string, rest: number, kitBytes: number, free: (folder: string) => number | null): void {
  const have = free(folder);
  const need = rest + kitBytes;
  if (have === null || have >= need) return;
  throw new CliError("local_write", "This disk has too little free space for the kit, so nothing was downloaded.", "machine",
    `The kit needs ${sizeText(need)} free in ${folder}: ${sizeText(rest)} to download and ${sizeText(kitBytes)} to unpack. ${sizeText(have)} is free there. Free disk space there, then run the same command again.`,
    { data: { reason: "disk_full" } });
}

/**
 * A refusal once the archive's sha256 matched the signed list, as the person reads it. A file in it that differs from the
 * list is kit_content_invalid: the same pull gets the same archive, so it is not tried again now, and it is reported as a
 * bad archive. A full disk or a folder this user cannot write keeps the checked download, and says the room the kit
 * needs. Anything else is returned as it is.
 */
function unpackRefused(e: unknown, dir: string, kitBytes: number, runId: string): unknown {
  if (e instanceof CliError) {
    if (e.code !== "kit_archive_invalid" || e.data?.local_write === true) return e;
    return new CliError("kit_content_invalid", e.message, "refused",
      writeLast("Nothing of the kit was installed, and its download was deleted. Pulling it again now gets the same archive, so pull it again later.", runId), { data: e.data });
  }
  const reason = localWriteReason(e);
  if (reason === null) return e;
  const kept = "The checked download is kept, so the next pull downloads nothing again.";
  return reason === "disk_full"
    ? new CliError("local_write", "The disk filled up while the kit was unpacked.", "machine", `${kept} Free ${sizeText(kitBytes)} in ${dir} to unpack it, then run the same command again.`, { data: { reason } })
    : new CliError("local_write", "This user cannot write the folder the kit is unpacked in.", "machine", `${kept} Make ${dir} writable for this user, then run the same command again.`, { data: { reason } });
}

/**
 * Something other than this pull's own download at the download's name: a link, a folder, a file another account owns or
 * can write, or a file that has a second name somewhere (a hard link). Nothing is written to it, and nothing it names
 * changes.
 */
const partialUnsafe = (path: string) => new CliError("kit_folder_unsafe", "Something other than a download of this pull stands where the kit downloads to, so nothing was written to it.", "refused",
  `Remove ${path}, then run the same kit pull again.`);

/** A plain file of this user's alone with one name: no link, no folder, no file another account owns or can write, no second name. */
const plainOwn = (st: Stats, owner: Owner): boolean => st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && onlyMine(st, owner);

/** The bytes a download already kept at `path` for a resume: 0 when there is none, refused when it is not a plain file of its own. */
function partialSize(path: string, owner: Owner): number {
  let st: Stats;
  try {
    st = lstatSync(path);
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return 0;
    throw e;
  }
  if (!plainOwn(st, owner)) throw partialUnsafe(path);
  return st.size;
}

/**
 * The download's file, opened so it can never write through a link or into a file it did not make. From the start ("w"):
 * whatever stands at the name goes (a link itself, never what it names) and the file is made new, by this pull alone.
 * A resume ("a"): never through a link, and only the plain file of its own that holds exactly the bytes kept.
 */
function openPartialFile(path: string, flags: "w" | "a", have: number, owner: Owner): number {
  const nofollow = constants.O_NOFOLLOW ?? 0;
  try {
    if (flags === "w") {
      rmSync(path, { force: true });
      return openSync(path, "wx", 0o600);
    }
    // Windows cannot truncate an append-only handle when a repeated prefix differs.
    const fd = openSync(path, constants.O_RDWR | nofollow);
    const st = fstatSync(fd);
    if (!plainOwn(st, owner) || st.size !== have) {
      closeSync(fd);
      throw partialUnsafe(path);
    }
    return fd;
  } catch (e) {
    // A name made again between the remove and the open, or a link put there between the check and the open.
    const code = (e as { code?: string }).code;
    if (code === "EEXIST" || code === "ELOOP") throw partialUnsafe(path);
    throw e;
  }
}

/** Compare a repeated part of a full response on the same file we append to. */
function matchingBytes(fd: number, offset: number, incoming: Uint8Array, scratch: Buffer): number {
  let matched = 0;
  while (matched < incoming.length) {
    const n = readSync(fd, scratch, 0, Math.min(scratch.length, incoming.length - matched), offset + matched);
    if (!n) throw new Error("the kept download is shorter than it was");
    const part = incoming.subarray(matched, matched + n);
    if (!scratch.subarray(0, n).equals(part)) {
      for (let i = 0; i < n; i++) if (scratch[i] !== part[i]) return matched + i;
    }
    matched += n;
  }
  return matched;
}

/** The most tries of one download, each resuming where the one before stopped. */
const TRIES = 5;
/**
 * A line that brings WINDOW_BYTES has a new minute, so a slow one goes on and a byte now and then holds nobody for ever.
 * The time of five silent tries also bounds the pauses requested by storage.
 */
const IDLE_MS = 60_000, WINDOW_BYTES = 1024;
const pauseBudget = () => ({ left: TRIES * IDLE_MS });

/** How long an address may take to answer at all while the kit has another one that may. */
const CONTACT_MS = 20_000;

/** Where one answer says the archive is: the signed address, and RightNow's own with its token when the answer has one. */
interface Places {
  url: URL;
  link: PullLink | null;
}

/** One of an answer's two addresses, and what the download learned of it. */
interface Place {
  /** One allowance for all addresses and renewals of this download. */
  pauses?: { left: number };
  /** Set for the pull link's address alone: its token goes with each request there (PullLink.headerFor). */
  link?: PullLink;
  /** One try, not TRIES, while the host has never answered: there is another address to ask. */
  once?: boolean;
  /** How long a try may wait for an answer at all, when that is less than the idle window. */
  contactMs?: number | undefined;
  /** The host itself answered at least once, and not something on the way to it. */
  answered?: boolean;
  /**
   * How the last download from here ended: `over` (the link is over, the kit is not), `proxy` (a proxy refused it),
   * `unreached` (no connection at all), `none` (this address does not have the kit). Unset: it was cut off or busy.
   */
  end?: "over" | "proxy" | "unreached" | "none" | undefined;
}

/** A web page that answered for the archive: a web filter's, a proxy's, a network's sign-in page. A kit archive never is one. */
const isPage = (res: Response): boolean => /^\s*(text\/html|application\/xhtml\+xml)\b/i.test(res.headers.get("Content-Type") ?? "");

/** An answer in RightNow's own form. Only its type is read: nothing of a refusal's body is. */
const isJson = (res: Response): boolean => /^\s*application\/json\b/i.test(res.headers.get("Content-Type") ?? "");

/** The archive's address is over, and the kit is not. */
const linkOver = () => new CliError("kit_url_expired", "The kit's download link expired.", "network", "Run the same kit pull again. It asks for a new link and resumes where it stopped.");

/** What is kept for the next pull, as a hint's first sentence. */
const keptWords = (have: number): string => (have > 0 ? "What was downloaded is kept." : "Nothing was downloaded.");

/** Bun returns a refused CONNECT as the download response. Storage can also send a 403 for an expired link. */
function proxyRefusal(res: Response, url: URL, have: number): CliError | null {
  const signIn = res.status === 407 || res.headers.has("Proxy-Authenticate");
  if (!signIn) {
    // A host NO_PROXY sends past the proxy was answered by itself: its 403 is never the proxy's.
    if (res.status !== 403 || url.protocol !== "https:" || !throughProxy(url.hostname)) return null;
    // Keep storage's structured errors on the expired-link path.
    const type = res.headers.get("Content-Type");
    if (type && !isPage(res) && !/^\s*text\/plain\b/i.test(type)) return null;
  }
  const host = url.hostname;
  const message = signIn ? "This network's proxy asks for its own sign-in." : `A proxy or firewall refused the download from ${host}.`;
  const step = signIn ? "they put the proxy's user and password in HTTPS_PROXY" : `their IT team allows https://${host} through the proxy`;
  const person = signIn ? "Put the proxy's user and password in HTTPS_PROXY" : `Ask your IT team to allow https://${host} through the proxy`;
  return Object.assign(
    new CliError("network", message, "network",
      `Stop and tell the person: ${step}, then run the same kit pull again. Never change the proxy settings yourself. ${keptWords(have)}`, { data: { host, cause: "proxy" } }),
    { person: `${keptWords(have)} ${person}, then run the same kit pull again.` },
  );
}

/**
 * The download host's answer was a web page, not the kit: a firewall, proxy or web filter on this network answered for
 * it, or the host was busy at each try. Nothing of it is written or reported to RightNow, and the host is named so it
 * can be let through. Letting it through is the person's step (their IT team's): an agent tries once more, then hands it on.
 */
function notTheKit(host: string, have: number): CliError {
  return Object.assign(
    new CliError("network", `The kit's download host ${host} answered with a web page, not the kit.`, "network",
      `${keptWords(have)} Run the same kit pull again once. If it repeats, stop and tell the person: a firewall, proxy or web filter on this network may answer for https://${host}, and they allow it through, then run the same kit pull again.`, { data: { host } }),
    { person: `${keptWords(have)} A firewall, proxy or web filter on this network may answer for it: allow https://${host} through it, then run the same kit pull again.` },
  );
}

/** The download was sent elsewhere (a redirect) or its certificate could not be checked: the same try meets it again. */
function turnedAway(cause: "redirect" | "tls", host: string, have: number): CliError {
  // Signing in to a proxy, or letting a host through it, is the person's to do, never an agent's.
  if (cause === "redirect") {
    return Object.assign(
      new CliError("network", `The kit's download host ${host} sent the download somewhere else, such as a proxy's sign-in page.`, "network",
        `${keptWords(have)} Stop and tell the person: they sign in to this network's proxy, or allow https://${host} through it, then run the same kit pull again.`, { data: { host, cause } }),
      { person: `${keptWords(have)} Sign in to this network's proxy, or allow https://${host} through it, then run the same kit pull again.` },
    );
  }
  // The CA to trust is the person's to give, as for RightNow's own address (api/client.ts unreachable).
  return Object.assign(
    new CliError("network", `Could not check the HTTPS certificate of the kit's download host ${host}.`, "network",
      `${keptWords(have)} Stop and tell the person: if this network inspects HTTPS, they set NODE_EXTRA_CA_CERTS to the CA file their IT team gives, then run the same kit pull again. Never set it yourself.`, { data: { host, cause } }),
    { person: `${keptWords(have)} If this network inspects HTTPS, set NODE_EXTRA_CA_CERTS to the CA file your IT team gives, then run the same kit pull again.` },
  );
}

/** The stored archive is not the signed size: the archive RightNow keeps is not the one it signed, so it is reported. */
const larger = (runId: string) => new CliError("kit_archive_invalid", "The kit archive is larger than its signed size.", "refused",
  writeLast("The download was deleted. Run the same kit pull again later.", runId));
const shorter = (runId: string) => new CliError("kit_archive_invalid", "The kit's stored archive is shorter than its signed size.", "refused",
  writeLast("The download was deleted. Run the same kit pull again later.", runId));

/** The sha256 of the first `bytes` bytes of `path`, read through node:fs in parts of 1 MB: the download kept for a resume. */
async function prefixHash(path: string, bytes: number, signal?: AbortSignal): Promise<Hash> {
  const h = createHash("sha256");
  const f = await openAsync(path, "r");
  try {
    const part = Buffer.allocUnsafe(1 << 20);
    for (let left = bytes; left > 0; ) {
      signal?.throwIfAborted();
      const { bytesRead } = await f.read(part, 0, Math.min(part.length, left), bytes - left);
      if (bytesRead === 0) throw new Error("the kept download is shorter than it was");
      h.update(part.subarray(0, bytesRead));
      left -= bytesRead;
    }
  } finally {
    await f.close();
  }
  return h;
}

/**
 * The archive downloaded to `partial` until it holds `total` bytes, resuming with Range, and its sha256, fed as each part
 * is written so the archive is never read back whole (a resume reads the bytes kept once). Only a full idleMs with
 * less than WINDOW_BYTES drops a try as stalled and the next one resumes. The bytes are taken as they
 * came (Accept-Encoding identity, never inflated by the runtime). A busy answer (a 5xx, a 429) is tried again whatever
 * its body. Any other answer that is not the archive (a web page, a compressed body, a 200 of a size other than the
 * signed one) is never written, and what was kept stays. A stored archive of another size (a 206's total, a 416) is
 * refused as not the signed one. `at` is there only for an answer with two addresses (fromPlaces).
 */
export async function downloadTo(url: URL, partial: string, total: number, o: Omit<PullOptions, "session" | "dir">, at?: Place): Promise<string> {
  const link = at?.link;
  if (at) at.end = undefined;
  const owner = o.owner ?? SELF;
  let have = partialSize(partial, owner);
  if (have > total) {
    rmSync(partial, { force: true });
    have = 0;
  }
  const write = o.writeChunk ?? ((fd: number, part: Uint8Array, offset: number) => writeSync(fd, part, 0, part.length, offset));
  const open = o.openPartial ?? ((path: string, flags: "w" | "a") => openPartialFile(path, flags, have, owner));
  const host = url.hostname;
  const idleMs = o.idleMs ?? IDLE_MS, windowBytes = o.windowBytes ?? WINDOW_BYTES;
  // The archive's sha256 so far: `hashed` bytes of the partial file are in it. null until it is known.
  let hash: Hash | null = null;
  let hashed = 0;
  // Tries made, tries whose request never got an answer from the download host, and tries it answered busy (a 5xx, a
  // 429) with a web page.
  let tries = 0;
  let unreached = 0;
  let busyPages = 0;
  // false once a resume was answered with the whole archive from its start: the host, or a proxy in front of it, does not resume.
  let resumes = true;
  // A busy host can name its own delay. Never shorten it to fit the remaining tries.
  let asked: number | null = null;
  const pauses = at?.pauses ?? pauseBudget();
  for (let attempt = 0; have < total && attempt < (at?.once && !at.answered ? 1 : TRIES); attempt++) {
    if (asked !== null) {
      const until = performance.now() + asked;
      o.progress?.waiting?.(new Date(Date.now() + asked).toISOString());
      pauses.left -= asked;
      while (!o.signal?.aborted && performance.now() < until) await sleep(Math.ceil(until - performance.now()), o.signal);
    } else if (attempt > 0) await sleep(Math.min(8000, (o.backoffMs ?? 500) * 2 ** attempt), o.signal);
    asked = null;
    if (o.signal?.aborted) throw pullStopped();
    // A resume's sha256 goes on from the bytes kept, read once before the try, so its time never counts against the try.
    if (have > 0 && (hash === null || hashed !== have)) {
      try {
        hash = await prefixHash(partial, have, o.signal);
        hashed = have;
      } catch {
        // read back whole once it is downloaded
        hash = null;
      }
    }
    if (o.signal?.aborted) throw pullStopped();
    const ctl = new AbortController();
    let stalled = false;
    const stall = () => { stalled = true; ctl.abort(); };
    let watch = setTimeout(stall, idleMs), fresh = 0;
    // A try dropped as stalled, with another to come: said, as an event and to a person.
    const stallSaid = () => {
      if (stalled && have < total && attempt + 1 < TRIES) o.progress?.stalled?.();
    };
    try {
      // Every try asks from the bytes kept, byte 0 too: a storage host's 206 says the size it holds (Content-Range) at
      // the first answer, so a 200 is never needed to tell a short stored archive from an answer that is not the kit.
      const headers: Record<string, string> = { "User-Agent": USER_AGENT, "Accept-Encoding": "identity", Range: `bytes=${have}-`, ...link?.headerFor(url) };
      let res: Response;
      tries++;
      const contact = at?.contactMs === undefined ? undefined : setTimeout(stall, at.contactMs);
      try {
        // decompress:false: the bytes as they came, never a small answer the runtime unpacks into gigabytes. The signed link
        // and the pull link's token never reach Bun's request log (verbose false, as every request rightnow sends:
        // api/client.ts), and a redirect is never followed, so neither is ever sent to another address.
        const init: RequestInit & { decompress: boolean; verbose: boolean } = { headers, redirect: "error", decompress: false, signal: o.signal ? AbortSignal.any([ctl.signal, o.signal]) : ctl.signal, verbose: false };
        res = await fetch(url, init);
      } catch (e) {
        if (o.signal?.aborted) throw pullStopped();
        // A redirect or a certificate that cannot be checked meets the next try the same way: said at once, in its own words.
        const cause = stalled ? "timeout" : causeOf(e);
        if (cause === "redirect" || cause === "tls") {
          if (at) at.end = "none";
          throw turnedAway(cause, host, have);
        }
        unreached++;
        stallSaid();
        continue;
      } finally {
        clearTimeout(contact);
      }
      const drop = () => res.body?.cancel().catch(() => {});
      const refusal = !res.ok && proxyRefusal(res, url, have);
      if (refusal) {
        await drop();
        if (at) at.end = "proxy";
        throw refusal;
      }
      let skip = 0;
      // A host busy for a moment (a 5xx, a 429) is tried again whatever its body: a front end's own error page is a web
      // page too, and passes. Only an answer that is not busy is read for what it is.
      if (res.status >= 500 || res.status === 429) {
        if (isPage(res)) busyPages++;
        if (at && (link || !isPage(res))) at.answered = true;
        await drop();
        const s = link || res.status === 429 || res.status === 503 ? retryAfterS(res.headers.get("Retry-After")) : null;
        if (s !== null && (s * 1000 > pauses.left || attempt + 1 === TRIES || (link && s * 1000 >= link.leftMs()))) {
          // Where the link cannot wait, the separate signed address can still serve the archive.
          if (link && at) { at.end = "none"; break; }
          if (at) at.answered = true;
          throw new CliError("kit_download_incomplete", "The kit download host is busy.", "network",
            `${keptWords(have)} Wait at least ${s} s, then run the same command to resume.`, { data: { retry_after_s: s } });
        }
        asked = s === null ? null : s * 1000;
        continue;
      }
      // A 403 page is a proxy's refusal. Any other page only says that this address does not have the kit.
      if (isPage(res)) {
        await drop();
        if (at) at.end = res.status === 403 ? "proxy" : "none";
        throw notTheKit(host, have);
      }
      if (at) at.answered = true;
      const encoding = res.headers.get("Content-Encoding");
      if (encoding !== null && !/^\s*identity\s*$/i.test(encoding)) {
        await drop();
        if (at) at.end = "none";
        throw new CliError("kit_download_bad", "The kit's download came compressed, and a kit download never is, so nothing of it was written.", "network",
          `${keptWords(have)} Run the same kit pull again. If it repeats, a proxy on this network changes downloads: allow https://${host} through it unchanged.`, { data: { host } });
      }
      // An expired V4 signed link answers 400 on Cloud Storage (403 and 410 elsewhere).
      // A pull link that is over answers 401, 403 or 410 in RightNow's own form, which is JSON.
      if (link ? [401, 403, 410].includes(res.status) && isJson(res) : res.status === 400 || res.status === 403 || res.status === 410) {
        await drop();
        if (at) at.end = "over";
        throw linkOver();
      }
      if (res.status === 206) {
        const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec((res.headers.get("Content-Range") ?? "").trim());
        if (range === null || Number(range[1]) !== have) {
          await drop();
          if (at) at.end = "none";
          throw new CliError("kit_download_bad", "The download resumed at the wrong place.", "network", `${keptWords(have)} Run the same kit pull again.`);
        }
        // The archive the host holds has another size than the signed one: never the kit, whatever more comes.
        if (range[3] !== "*" && Number(range[3]) !== total) {
          await drop();
          throw Number(range[3]) < total ? shorter(o.id) : larger(o.id);
        }
      } else if (res.status === 200) {
        // Not the archive's size: a filter's or a proxy's answer of a type other than a web page. Nothing of it is
        // written or reported, and what was kept stays whole for the next pull.
        const length = res.headers.get("Content-Length");
        if (length !== null && Number(length) !== total) {
          await drop();
          if (at) at.end = "none";
          throw notTheKit(host, have);
        }
        // The host ignored Range. Keep the saved prefix as long as the incoming bytes agree.
        if (have > 0) resumes = false;
        skip = have;
      } else if (res.status === 416) {
        // Nothing from the byte asked (byte 0 included): the archive the host holds ends before its signed size.
        await drop();
        throw shorter(o.id);
      } else {
        await drop();
        if (at) at.end = "none";
        throw new CliError("kit_download_bad", `The kit's download answered ${res.status}.`, "network",
          writeLast(`${keptWords(have)} Run the same kit pull again: it asks RightNow for a new download link.`, o.id));
      }
      let fd: number;
      try {
        fd = open(partial, have === 0 ? "w" : "a");
        if (have === 0) ftruncateSync(fd, 0);
      } catch (e) {
        await drop();
        // This machine refused the partial file: what it still holds is said as kept.
        throw downloadRefused(e, partial, have === 0 ? Math.max(0, keptOwn(partial, owner)) : have, total);
      }
      try {
        // A download from the start has nothing kept to go on from.
        if (have === 0) {
          hash = createHash("sha256");
          hashed = 0;
        }
        if (!res.body) continue;
        const scratch = skip ? Buffer.allocUnsafe(Math.min(skip, 64 * 1024)) : null;
        for await (const chunk of res.body) {
          if (!chunk.length) continue;
          fresh += chunk.length;
          if (fresh >= windowBytes) {
            fresh = 0;
            clearTimeout(watch);
            watch = setTimeout(stall, idleMs);
          }
          let part = chunk;
          if (skip && scratch) {
            const repeated = chunk.subarray(0, skip);
            const same = matchingBytes(fd, have - skip, repeated, scratch);
            skip -= same;
            if (same < repeated.length) {
              // The old hash includes the damaged tail. Read back the repaired file before accepting it.
              ftruncateSync(fd, have - skip);
              have -= skip;
              skip = 0;
              hash = null;
            }
            part = chunk.subarray(same);
          }
          if (!part.length) continue;
          if (have + part.length > total) throw larger(o.id);
          // Every byte of the part, or the machine's own refusal: a write that takes only part of it is written again.
          writeAll(fd, part, (file, rest) => write(file, rest, have + part.length - rest.length));
          if (hash !== null && hashed === have) {
            hash.update(part);
            hashed += part.length;
          }
          have += part.length;
          o.progress?.(have, total);
          if (o.signal?.aborted) break;
        }
      } catch (e) {
        if (o.signal?.aborted) throw pullStopped();
        if (e instanceof CliError) {
          rmSync(partial, { force: true });
          throw e;
        }
        // What the file really holds: a write cut short took only part of a part.
        have = fstatSync(fd).size;
        // A full disk or a folder this user cannot write stops the pull at once. What was downloaded stays: once there
        // is room, the next pull resumes from it.
        if (diskError(e)) throw downloadRefused(e, partial, have, total);
        // the connection dropped, or the try stalled: the next one resumes from `have`
        stallSaid();
      } finally {
        closeSync(fd);
      }
    } finally {
      clearTimeout(watch);
    }
  }
  if (o.signal?.aborted) throw pullStopped();
  if (have === total) {
    if (hash !== null && hashed === total) return hash.digest("hex");
    try { return await sha256File(partial, o.signal); } catch (e) {
      if (o.signal?.aborted) throw pullStopped();
      throw e;
    }
  }
  if (at && tries > 0 && unreached === tries) at.end = "unreached";
  // Not one try reached the download host and nothing is here to resume: the host is named, so a firewall or a
  // proxy that lets RightNow through but not the kit's host can be told apart from a dropped download.
  if (have === 0 && tries > 0 && unreached === tries) {
    throw new CliError("network", `Could not reach the kit's download host ${url.hostname}.`, "network", `Nothing was downloaded. Allow https://${url.hostname} through this machine's firewall or proxy, then run the same command again.`, { data: { host: url.hostname } });
  }
  // Every try the host answered, it answered busy with a web page: a firewall, proxy or web filter in front of it may
  // answer so, and the host is named as for a page that was not busy.
  if (busyPages > 0 && busyPages === tries - unreached) throw notTheKit(host, have);
  if (!resumes) {
    throw new CliError("kit_download_incomplete", `The kit download did not finish, and its download host ${host}, or a proxy in front of it, does not resume a download.`, "network",
      "Run the same kit pull again. It downloads the kit from the start.", { data: { resume: false } });
  }
  throw new CliError("kit_download_incomplete", "The kit download did not finish.", "network", "Run the same command again. It resumes where it stopped.");
}

/**
 * The most times one command asks RightNow where the kit is: the pull itself, and once more. An order has as many pulls
 * in an hour as it has GPUs, plus two, so a command never takes all of them, however often its line is cut.
 */
const ASKS = 2;

/** Ends at the pull link that leave its archive to be asked for at the signed address. Any other is the pull's own end. */
const GO_ON: readonly string[] = ["kit_url_expired", "kit_download_bad", "kit_download_incomplete", "network"];

/**
 * The archive from the places one answer names, and its sha256. With no pull link: the signed address, as ever. With
 * one, that comes first, then the signed address of the SAME answer from the bytes kept, which costs no pull of the
 * order's hour. A proxy's own refusal is said at once, as at any address. RightNow is asked for a new answer (`again`)
 * only when the signed address is over too, or cannot be reached while the link is over: never on a timer, never while
 * the signed address answers, and never while the link itself may still go on.
 */
async function fromPlaces(first: Places, again: () => Promise<Places>, partial: string, total: number, o: PullOptions): Promise<string> {
  let places = first;
  const pauses = pauseBudget();
  const contactMs = o.answerMs ?? CONTACT_MS;
  for (let asks = 1; ; asks++) {
    const { url, link } = places;
    if (link === null) return downloadTo(url, partial, total, o, { pauses });
    const door: Place = { link, once: true, contactMs, pauses };
    let said: unknown;
    const viaLink = async (): Promise<string | null> => {
      try {
        return await downloadTo(new URL(link.href), partial, total, o, door);
      } catch (e) {
        // A proxy that shuts RightNow's own name can still let the other one through, as it did before this name was there.
        if (!(e instanceof CliError) || (door.end !== "proxy" && !GO_ON.includes(e.code))) throw e;
        said = e;
        return null;
      }
    };
    const whole = await viaLink();
    if (whole !== null) return whole;
    // A network that answers for the one name and is silent for the other is one that opens RightNow's names alone. A
    // network slow for both waits here as long as ever.
    const store: Place = { contactMs: door.answered ? contactMs : undefined, pauses };
    try {
      return await downloadTo(url, partial, total, o, store);
    } catch (e) {
      const unreached = !store.answered && e instanceof CliError && (e.code === "network" || e.code === "kit_download_incomplete");
      // Shut out at both: the name to let through is RightNow's own.
      if (door.end === "proxy" && store.end === "proxy") throw said;
      if (store.end !== "over" && !unreached) throw e;
      if (unreached) {
        // Cut off, busy or not reached, and not over: the same link goes on, at no new pull.
        if (door.end === undefined || door.end === "unreached") {
          door.once = false;
          door.contactMs = undefined;
          const rest = await viaLink();
          if (rest !== null) return rest;
        }
        // A new answer would name the same two hosts, so it helps only a link that is over.
        if (door.end !== "over") throw door.end === "none" ? e : said;
      }
      if (asks >= ASKS) throw linkOver();
    }
    places = await again();
  }
}

/**
 * What Windows answers for a moment while another program has a file or folder open (a virus scanner, an indexer or a
 * sync client opening a new file, a terminal or an editor in a folder), or while another process removes a file under
 * that name: a refusal that passes, so the step is tried again. Elsewhere none of these passes by itself.
 */
const PASSING = new Set(["EPERM", "EACCES", "EBUSY"]);
export const passingRefusal = (e: unknown): boolean => process.platform === "win32" && PASSING.has((e as { code?: string }).code ?? "");

/** How long a rename or a remove of the pull's own that another program holds up is tried again. */
const HELD_MS = 5_000;

/** kit_in_use: a program on this machine has the kit folder, or a file of it, open (Windows). */
function kitInUse(message: string, hint: string): CliError {
  return new CliError("kit_in_use", message, "machine", hint);
}

/** The step after kit_in_use: what is kept, then what the person closes. */
const IN_USE_HINT = "The download is kept, so nothing is downloaded again. Close the program that has the kit folder or a file in it open (a terminal or an editor in it, a file viewer), or run the pull from the folder above, then run the same kit pull again.";

/**
 * Run `step`, a rename or a remove of the pull's own folders and files, and while another program holds one of them open
 * (passingRefusal) try it again for up to `ms`. Still held then: `held()`. Any other refusal is thrown as it is.
 */
async function whileHeld(step: () => void, ms: number, held: () => CliError): Promise<void> {
  const until = Date.now() + ms;
  for (let wait = 50; ; wait = Math.min(500, wait * 2)) {
    try {
      step();
      return;
    } catch (e) {
      if (!passingRefusal(e)) throw e;
      if (Date.now() >= until) throw held();
    }
    await Bun.sleep(wait);
  }
}

/** Remove `path` and all it holds, trying again while another program holds it open: never throws, what stays is swept by a later pull. */
async function removeSoft(path: string, ms: number): Promise<void> {
  try {
    await whileHeld(() => rmSync(path, { recursive: true, force: true }), ms, () => new CliError("kit_in_use", "held", "machine"));
  } catch {
    // left as it is: the next pull of this kit that finds it in place removes it
  }
}

/** Is `path` the folder `folder` or inside it, as this machine compares names (case aside on Windows)? */
function within(path: string, folder: string): boolean {
  const r = relative(process.platform === "win32" ? folder.toLowerCase() : folder, process.platform === "win32" ? path.toLowerCase() : path);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
}

/**
 * A free name beside the kit folder for a kit that changed: the time to the millisecond, then -2, -3 while that name is
 * taken, so two mends in one second never meet. `now` is for tests only.
 */
export function asideName(final: string, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(".", "");
  const taken = (p: string) => {
    try {
      lstatSync(p);
      return true;
    } catch {
      return false;
    }
  };
  let name = `${final}.changed-${stamp}`;
  for (let n = 2; taken(name); n++) name = `${final}.changed-${stamp}-${n}`;
  return name;
}

/**
 * Why a kit already in place with the very signed list RightNow sends did not open, when pulling it again mends it: a
 * file, the signature or the key id on this machine no longer verifies (kit_changed, kit_signature_bad,
 * kit_key_unknown), so the kit downloaded again in its place opens. A kit another user owns or can change
 * (kit_folder_unsafe), a kit's own manifest.json this CLI cannot run (kit_manifest_invalid: its bytes are the signed
 * ones, so a new download is the same), and an error of this machine are not: they are refused as they are.
 */
const MENDED_BY_PULL = new Set(["kit_changed", "kit_signature_bad", "kit_key_unknown"]);
export const mendedByPull = (e: unknown): boolean => e instanceof CliError && MENDED_BY_PULL.has(e.code);

/** Only the kit's signature no longer verifies here: its key is one this CLI no longer pins, or the signature is not the list's. */
const signatureOnly = (e: unknown): boolean => e instanceof CliError && (e.code === "kit_signature_bad" || e.code === "kit_key_unknown");

const textOf = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

/** A kit's signature as the folder keeps it, as kit pull writes it. */
const signatureText = (a: Pick<KitAnswer, "key_id" | "signature">): string => JSON.stringify({ key_id: a.key_id, signature: a.signature }) + "\n";

/**
 * A valid signature binds the installed files even when a later answer reuses both IDs.
 * Another signature or a corrected purchase record can describe those same bytes.
 * A missing or damaged local list still follows the ordinary repair path.
 */
function anotherKit(final: string, m: AnyManifest, keys: Readonly<Record<string, string>>): boolean {
  let text: string;
  try {
    text = readFileSync(join(final, MANIFEST_FILE), "utf8");
    const sig = JSON.parse(readFileSync(join(final, SIGNATURE_FILE), "utf8")) as { key_id?: unknown; signature?: unknown };
    if (typeof sig?.key_id !== "string" || typeof sig?.signature !== "string") return false;
    verifyManifest(Buffer.from(text, "utf8"), sig.signature, sig.key_id, keys);
  } catch {
    return false;
  }
  // A verified signed list in a format we cannot compare is never replaced in place.
  let other: AnyManifest;
  try { other = readList(text); } catch { return true; }
  if (other.kit_id !== m.kit_id || other.run_id !== m.run_id ||
      other.archive.sha256 !== m.archive.sha256 || other.archive.bytes !== m.archive.bytes ||
      other.files.length !== m.files.length) return true;
  const prior = new Map(other.files.map(f => [f.path, f]));
  return m.files.some(f => {
    const file = prior.get(f.path);
    return !file || file.sha256 !== f.sha256 || file.bytes !== f.bytes || file.executable !== f.executable;
  });
}

/**
 * A pull that refuses the kit (its signature, its key, its signed list or its archive) tells RightNow which of those it
 * was, as one closed code (kit/report.ts), only with --post. data.reported says if it was taken.
 */
export async function pullKit(o: PullOptions): Promise<Pulled> {
  checkExpectedKit(o.expectKit);
  if (!ID.test(o.id)) throw new CliError("usage", "That is not a run id.", "usage");
  try {
    const pulled = await withOneUser(() => pullChecked(o));
    besideRenewal(copy => copy.observed(pulled.run_id, "pulled"));
    // A repeat keeps the permissions it finds, so the line names a folder of its own: only a fresh pull can grant access.
    if (!o.shared && !o.checkUpdate && !pulled.already) {
      const flags = typedHere(), named = o.dir !== "." || flags?.has("dir");
      // In one's own home and without a word on the folder nobody else is meant to read it, so nothing is said.
      const forOthers = named || (o.owner ?? SELF).uid === 0 || relative(homedir(), pulled.kit_dir).startsWith("..");
      // The pull has closed its folder by now, whatever its owner's own bits are.
      if (forOthers && (process.platform === "win32" ? ownerOnlyProfilePath(pulled.kit_dir, true) : shareLines(pulled.kit_dir).length > 0)) {
        const line = nextStep(["kit", "pull"], { name: "id", value: o.id }, {
          dir: "SHARED_DIR", gpu: o.gpu, "expect-kit": o.expectKit, refresh: flags?.has("refresh") || undefined,
          ...(o.post ? { post: true } : { "no-send": true }), shared: true,
        });
        pulled.access_note = `Only this user can open this copy. For one that others on this computer can read, pull into an empty folder:\n  ${nextLine(line)}`;
        o.progress?.access?.(pulled.access_note);
      }
    }
    return pulled;
  } catch (e) {
    if (o.existingOnly) throw e;
    throw await reportPullRefusal(e, o.session, o.id, o.post, o.signal);
  }
}

/** The largest signed list a kit pull takes, in characters. */
const MANIFEST_MAX = 64 * 1024 * 1024;

/**
 * The kit answer (its signed list, as a JSON string) may be large, and a slow link brings it slowly: its headers come
 * within the call's time, and its body is read for as long as it keeps coming, cut only when nothing more comes for the
 * same time. Its size is bounded by the most bytes a signed list of `chars` characters takes written as a JSON string
 * (each character six bytes at most, as an escape such as \u0001), and a little more, so no list this CLI takes is cut.
 */
export const kitAnswerMax = (chars: number): number => 6 * chars + (1 << 20);
const KIT_ANSWER_MAX = kitAnswerMax(MANIFEST_MAX);

const notFolder = () => usage("--dir names a file, not a folder.", "Give --dir the path of a folder, or of a new folder to make. No part of it may be a file.");

const tooLong = () => new CliError("local_write", "The folder name is too long to create.", "machine",
  "Choose a shorter path with --dir.", { data: { reason: "not_writable" } });

/** The folders on the way to `dir` that are not there yet, the deepest first. */
export function foldersToMake(dir: string): string[] {
  const missing: string[] = [];
  const full = resolve(pathArg(dir));
  if (windowsNameTooLong(full)) throw tooLong();
  for (let at = full; !existsSync(at) && dirname(at) !== at; at = dirname(at)) missing.push(at);
  return missing;
}
/** A pull that brought nothing leaves no folder of its own behind. rmdir takes an empty folder and nothing else. */
export function dropEmpty(folders: readonly string[]): void {
  for (const folder of folders) {
    try {
      rmdirSync(folder);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return;
    }
  }
}

function preparePullFolder(dir: string, shared: boolean | undefined, owner: Owner): void {
  try {
    // Recheck after any wait for the signed list, before writing into a newly synced folder.
    if (process.platform === "win32") checkWindowsPullLocation(dir);
    if (process.platform === "win32" && !shared) prepareWindowsPullFolder(dir, ownFolder);
    else mkdirSync(dir, { recursive: true, mode: kitModes(shared).folder });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "EEXIST" || code === "ENOTDIR") throw notFolder();
    if (code === "ENAMETOOLONG") throw tooLong();
    if (code === "ENOENT") throw usage("--dir is on a drive or folder that is not there.", "Nothing was downloaded. Connect it, or choose another folder with --dir.");
    throw e;
  }
  if (!foldersAboveSafe(realpathSync(dir), owner)) throw pullFolderUnsafe();
}

/** For an ordinary kit pull only. Explicit workspace, profile, update, deploy,
 * server-key and refresh requests must obtain their own server answer. */
export async function reuseOrPull(
  o: Pick<PullOptions, "dir" | "id" | "shared" | "keys" | "gpu" | "gpu_here" | "signal">,
  request: () => Promise<Pulled>,
): Promise<Pulled> {
  if (!ID.test(o.id)) throw usage("That is not a run id.");
  if (o.signal?.aborted) throw pullStopped();
  const dir = resolve(pathArg(o.dir));
  // For a new directory which may exceed the Windows limit, only the signed
  // answer can give the exact kit ID length. Keep the no-write check below.
  if (process.platform === "win32" && !o.shared && !existsSync(dir) &&
      partFolder(dir, "x".repeat(64)).length > WINDOWS_PATH_MAX) return request();
  preparePullFolder(dir, o.shared, SELF);
  const { localKitForRun, withRunPullLock } = await import("./local.ts");
  // The kit here where the typed GPU is a part of its GPU's name alone: RightNow says whether it was ordered for that one.
  let unsure: CliError | undefined;
  const checked = async (): Promise<Pulled | null> => {
    if (o.signal?.aborted) throw pullStopped();
    const kit = await localKitForRun(dir, o.id, o.keys, o.signal);
    if (o.signal?.aborted) throw pullStopped();
    if (!kit) return null;
    const m = kit.manifest;
    if (o.gpu !== undefined && !kitForGpu(m.order.gpu_name, o.gpu, o.gpu_here)) {
      const data = { run: o.id, gpu: o.gpu, kit_gpu: m.order.gpu_name, kit_gpu_count: m.order.gpu_count };
      if (!mayBeForGpu(m.order.gpu_name, o.gpu, o.gpu_here)) throw new CliError("kit_not_offered", "The checked local kit is for a different GPU type.", "refused",
        `Nothing was downloaded. The kit in this folder needs ${m.order.gpu_count}x ${m.order.gpu_name} on Linux. Review --gpu and --dir, or add --refresh to ask RightNow for this run's current kit.`, { data });
      unsure = new CliError("kit_not_offered", `The kit in this folder is for ${m.order.gpu_name}.`, "refused",
        `Nothing was downloaded. ${o.gpu_here?.name ?? o.gpu} can be another GPU, and RightNow could not be asked. If the kit's GPU is the one you mean, run the same line without --gpu.`, { data });
      return null;
    }
    besideRenewal(copy => copy.observed(m.run_id, "pulled"));
    return { kit_dir: kit.dir, kit_id: m.kit_id, run_id: m.run_id, order: m.order, files: kit.files,
      bytes: kit.bytes, already: true, moved_aside: null, local_only: true };
  };
  let entered = false;
  try {
    return await withRunPullLock(dir, o.id, async () => {
      entered = true;
      return (await checked()) ?? await request().catch((e: unknown) => {
        throw unsure && e instanceof CliError && (e.exit === "network" || e.exit === "auth") ? unsure : e;
      });
    }, o.signal);
  } catch (e) {
    // A mounted kit can be readable but its parent cannot take a lock.
    // Only a fully checked local answer is possible there. Never retry a request.
    if (!entered && ["EROFS", "EACCES", "EPERM"].includes((e as NodeJS.ErrnoException).code ?? "")) {
      const copy = await checked();
      if (copy) return copy;
      if (unsure) throw unsure;
    }
    throw e;
  }
}

/** RightNow asked for the run's kit: its signed list and where its archive is. Each ask is one pull of the order's hour. */
async function askForKit(o: PullOptions): Promise<KitAnswer & { link: PullLink | null }> {
  const answerMs = o.answerMs ?? 30_000;
  const path = `/optimizations/${o.id}/kit`;
  const r = await authed<Partial<KitAnswer & { pull_link: unknown }>>(o.session, {
    method: "GET", path, signal: o.signal, timeoutMs: answerMs,
    large: { idleMs: answerMs, maxBytes: KIT_ANSWER_MAX },
  }).catch((e: unknown) => {
    // A read cancelled in flight returns a network error with no transport cause.
    if (o.signal?.aborted && e instanceof CliError && e.code === "network" && !e.data) throw pullStopped();
    // The kit is newer than this copy of the CLI, which is what is too old: nothing is wrong with the kit.
    if (e instanceof CliError && e.code === "cli_outdated" && e.data?.kit_opens === "next_release" && answeredNo(e, path)) throw new CliError(e.code, "This kit opens with a release of rightnow that is not out yet.", e.exit, `Nothing was downloaded, and no update helps today. The kit stays yours. Run this command again once a release after ${VERSION} is out.`, { data: e.data, retry: false });
    if (e instanceof CliError && e.code === "cli_outdated" && answeredNo(e, path)) throw new CliError(e.code, e.data?.cli_min ? e.message : `This rightnow (${VERSION}) is too old for this kit.`, e.exit, `Nothing was downloaded. ${upgradeAdvice()} Then run this command again.`, { data: e.data });
    // Only the kit read, never a sign-in refresh. Keep the original error's wait, retry policy and route.
    if (!o.existingOnly && !o.checkUpdate && e instanceof CliError && e.code === "rate_limited" && answeredNo(e, path)) {
      e.message = [
        "Too many kit download requests. Your kit and access are unchanged.",
        "A kit folder that rightnow kit check finds whole needs no new download.",
        "For many machines, pull once into a private image or a protected shared volume.",
        "Verify a local copy on each node. Reuse it for restarts.",
      ].join("\n");
    }
    throw e;
  });
  const a = r.body ?? {};
  if (typeof a.manifest !== "string" || typeof a.signature !== "string" || typeof a.key_id !== "string" || typeof a.url !== "string" || a.manifest.length > MANIFEST_MAX) {
    throw new CliError("server", "The server's kit answer was not complete.", "network");
  }
  return { manifest: a.manifest, signature: a.signature, key_id: a.key_id, url: a.url, link: PullLink.read(a.pull_link) };
}

async function pullChecked(o: PullOptions): Promise<Pulled> {
  if (o.signal?.aborted) throw pullStopped();
  if (process.platform === "win32" && !o.existingOnly) checkWindowsPullLocation(resolve(pathArg(o.dir)));
  const answer = await askForKit(o);
  // The signed bytes are the manifest string as UTF-8, exactly as the server sent it.
  let m: AnyManifest;
  try {
    verifyManifest(Buffer.from(answer.manifest, "utf8"), answer.signature, answer.key_id, o.keys ?? KIT_KEYS);
    try {
      m = readList(answer.manifest);
    } catch (e) {
      if (e instanceof CliError) throw e;
      throw new CliError("kit_manifest_invalid", "The kit's signed list is not JSON.", "refused", writeLast(MANIFEST_STEP));
    }
  } catch (e) {
    // The person asked for this run: its id goes into the report.
    throw forRun(e, o.id);
  }
  if (m.run_id !== o.id) throw new CliError("kit_manifest_invalid", "The signed kit belongs to another run.", "refused", writeLast("Nothing was downloaded. Pull the kit again later.", o.id));
  if (o.expectKit !== undefined && m.kit_id !== o.expectKit) throw kitSelectionChanged(o.expectKit, m.kit_id, "run");
  o.checkUpdate?.(m, createHash("sha256").update(answer.manifest, "utf8").digest("hex"));
  if (o.signal?.aborted) throw pullStopped();
  // A kit for another GPU type than --gpu asked for is never installed in its place: checked on the signed list, before
  // anything downloads or a folder is made. The run itself was asked for that type before, where the sign-in may read it.
  if (o.gpu !== undefined && !mayBeForGpu(m.order.gpu_name, o.gpu, o.gpu_here)) {
    throw new CliError("kit_not_offered", `RightNow sent this run's kit for ${m.order.gpu_name}, not a kit for the GPU type --gpu names, so nothing was downloaded.`, "refused",
      `This kit needs ${m.order.gpu_count}x ${m.order.gpu_name} on Linux. Review the original --gpu and --dir before trying again.${o.post && !isKitKey(o.session) ? "" : " Keep --no-send."}`,
      { data: { run: o.id, gpu: o.gpu, kit_gpu: m.order.gpu_name, kit_gpu_count: m.order.gpu_count } });
  }

  const dir = resolve(pathArg(o.dir));
  // A --dir that names a file, or a path through one: nothing is made, locked or downloaded.
  let there: Stats | null = null;
  try {
    there = statSync(dir);
  } catch (e) {
    if ((e as { code?: string }).code === "ENOTDIR") throw notFolder();
    // not there yet: made below
  }
  if (there !== null && !there.isDirectory()) throw notFolder();
  const final = join(dir, `kit-${m.kit_id}`);
  if (o.existingOnly) {
    const missing = () => new CliError("start_refused", "The exact kit could not be confirmed in this shared folder.", "refused",
      "Nothing was downloaded or started. Review the kit folder returned by the original pull.");
    if (!existsSync(join(final, MANIFEST_FILE)) || !lstatSync(final).isDirectory()) throw missing();
    const { openKit } = await import("./local.ts");
    const installed = await openKit(final, o.keys ?? KIT_KEYS, o.owner ?? SELF);
    if (installed.dir !== join(realpathSync(dir), basename(final)) ||
        installed.manifest_sha256 !== createHash("sha256").update(answer.manifest, "utf8").digest("hex")) throw missing();
    return { kit_dir: installed.dir, kit_id: m.kit_id, run_id: m.run_id, order: m.order,
      files: installed.files, bytes: installed.bytes, already: true, moved_aside: null };
  }
  // On Windows the download's folder and the unpack folder take this user's own access list, and the tool that sets it
  // reads no path of 260 characters or more: a --dir that deep is refused before anything is made or downloaded, with
  // the length that fits. Every other read and write of the pull takes a longer path. A kit already in place there
  // (pulled where it fits, then moved) is still read, as every kit step reads it.
  const tooDeep = (): void => {
    if (process.platform !== "win32" || o.shared === true) return;
    const deepest = partFolder(dir, m.kit_id).length;
    if (deepest <= WINDOWS_PATH_MAX) return;
    const most = WINDOWS_PATH_MAX - (deepest - dir.length);
    throw usage(`--dir is too deep on Windows: the folders the kit is downloaded and unpacked in would be ${WINDOWS_PATH_MAX + 1} characters or more.`,
      `Nothing was downloaded. Run the same kit pull with a full --dir path of at most ${most} characters, such as C:\\kits.`);
  };
  if (!existsSync(join(final, MANIFEST_FILE))) tooDeep();
  const modes = kitModes(o.shared);
  preparePullFolder(dir, o.shared, o.owner ?? SELF);
  // Loaded here: local.ts reads this file's names, so a static import would be a cycle.
  const { openAnyKit, withPullLock } = await import("./local.ts");
  const base = { kit_dir: final, kit_id: m.kit_id, run_id: m.run_id, order: m.order };
  const heldMs = o.heldMs ?? HELD_MS;
  // What a pull of this kit stopped hard, or refused, left beside it: its download (and on Windows the download's own
  // folder), its unpack folder, and its lock. Never a link: what a link names is not the pull's.
  const leftovers = (): string[] => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return [];
    }
    const ours = new Set([`.kit-${m.kit_id}.part`, `.kit-${m.kit_id}.tmp`, `.kit-${m.kit_id}.pull.lock`]);
    return names.filter((n) => ours.has(n) || isPartial(n, m.kit_id)).map((n) => join(dir, n)).filter((p) => {
      try {
        return !lstatSync(p).isSymbolicLink();
      } catch {
        return false;
      }
    });
  };
  // Removed under the pull lock, so never while a pull of this kit runs: taking the lock takes over one whose pull is
  // gone, and letting go removes it. Best effort: a folder this user cannot write keeps them, and the answer stays.
  const sweep = async (): Promise<void> => {
    for (const p of leftovers()) if (!p.endsWith(".pull.lock")) await removeSoft(p, 0);
  };
  const keys = o.keys ?? KIT_KEYS;
  const sigPath = join(final, SIGNATURE_FILE);
  // The kit in place keeps another signature than the one RightNow sends with the same list now (a key it signs with since).
  const sigStale = (): boolean => textOf(join(final, MANIFEST_FILE)) === answer.manifest && textOf(sigPath) !== signatureText(answer);
  /**
   * The signature RightNow sends now, put in place of the kit's own while the list in place is the very one it signs:
   * a kit signed with a key a later rightnow no longer pins still opens then, with nothing downloaded again. Written
   * beside it and renamed over it, under the pull lock, with the access the kit's own had.
   */
  const keepSignature = (): void => {
    if (!sigStale()) return;
    let mode = modes.file;
    try {
      mode = (statSync(sigPath).mode & 0o004) !== 0 ? 0o644 : 0o600;
    } catch {
      // none there: the pull's own
    }
    const tmp = `${sigPath}.${process.pid}.tmp`;
    whileOpen(final, statSync(final).mode & 0o777, () => {
      rmSync(tmp, { force: true });
      writeFileSync(tmp, signatureText(answer), { mode, flag: "wx" });
      try {
        renameSync(tmp, sigPath);
      } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
      }
    });
  };
  // Best effort on an answer of already: a folder this user cannot write keeps the signature it has, which opens.
  const tidy = async (): Promise<void> => {
    await sweep();
    try {
      keepSignature();
    } catch {
      // a read-only mount, or a program holding the file open
    }
  };
  const already = async (locked: boolean): Promise<Pulled> => {
    if (leftovers().length > 0 || sigStale()) await (locked ? tidy() : withPullLock(dir, m.kit_id, tidy).catch(() => {}));
    return { ...base, files: m.files.length, bytes: m.files.reduce((s, f) => s + f.bytes, 0), already: true, moved_aside: null };
  };
  // A kit folder that a server runs from keeps its name: the Stop line finds the server there, and its own files too.
  const notServed = async (): Promise<void> => {
    const on = (await import("./deploy-start.ts")).servedFrom(final, m.run_id, o.system);
    if (on) throw on;
  };
  const another = () => new CliError("exists", "A different signed kit already uses this folder.", "refused",
    "The existing kit is unchanged. To keep a separate copy, choose another --dir.");
  // The kit in place opens cleanly (its signature, every file, who owns them), or why not: null when it opens.
  const opens = (): Promise<unknown> => openAnyKit(final, keys, o.owner ?? SELF).then(() => null, (e: unknown) => e ?? new Error("kit did not open"));
  // The kit in place opens with RightNow's signature of today in place of its own: every file as that list says.
  const opensSigned = (): Promise<boolean> => openAnyKit(final, keys, o.owner ?? SELF, { key_id: answer.key_id, signature: answer.signature }).then(() => true, () => false);
  // A kit already in place is answered before the lock and with no write, so a pull again into a folder this user
  // cannot write (a read-only mount) still answers already, but only once the kit opens cleanly as every kit step opens
  // it. The kit folder appears by one rename, so one read whole here is complete. A kit another user owns or can change
  // is refused here (kit_folder_unsafe), never answered as already here. Any other kit that does not open, none yet,
  // one that went missing while it was read (another pull moving it aside), and another list of this kit wait for the
  // lock. Another kit under this name is never touched.
  const inPlace = textOf(join(final, MANIFEST_FILE));
  if (inPlace !== null && inPlace !== answer.manifest && anotherKit(final, m, keys)) throw another();
  if (inPlace === answer.manifest) {
    const failed = await opens();
    if (failed === null) return already(false);
    if (failed instanceof CliError && failed.code === "kit_folder_unsafe") throw failed;
  }
  // One pull of this kit into this folder at a time: they share the partial download and the unpack folder.
  return withPullLock(dir, m.kit_id, async (): Promise<Pulled> => {
    let mend = false;
    if (existsSync(final)) {
      const prior = textOf(join(final, MANIFEST_FILE));
      if (prior !== answer.manifest && anotherKit(final, m, keys)) throw another();
      // One another user owns or can change is refused as it is, whatever list it holds.
      const failed = await opens();
      if (failed instanceof CliError && failed.code === "kit_folder_unsafe") throw failed;
      // The same signed list: kept as it is only when the kit opens cleanly. One whose files, signature or key no longer
      // verify here is pulled again and then moved aside, never deleted, so the kit_changed hint (pull it again) ends
      // the loop. One whose only fault is its signature takes RightNow's of today when every file still matches, and
      // nothing is downloaded. Anything else that pulling again would not mend is refused as it is. A folder of this
      // kit with no list, one not verified, or corrected metadata for the same bytes can be pulled again.
      if (prior === answer.manifest) {
        if (failed === null) return already(true);
        if (!mendedByPull(failed)) throw failed;
        if (signatureOnly(failed) && (await opensSigned())) {
          keepSignature();
          return already(true);
        }
      }
      mend = true;
      await notServed();
      // Windows never moves a folder a process works in: this one's own is known before anything downloads.
      if (process.platform === "win32" && within(process.cwd(), final)) {
        throw kitInUse("This command runs from inside the kit folder, so the kit that changed cannot be moved aside.", "Nothing was downloaded. Run the same kit pull from another folder, such as the folder above.");
      }
    }
    let moved: string | null = null;
    // A kit in place that does not open is mended only where its folders take their access list.
    tooDeep();
    const tmp = join(dir, `.kit-${m.kit_id}.tmp`);
    // An unpack folder a pull stopped hard left, which another program may still hold open.
    await whileHeld(() => rmSync(tmp, { recursive: true, force: true }), heldMs, () => kitInUse("A program on this machine holds a file of an earlier unpack of this kit open, so the kit was not unpacked.", IN_USE_HINT));
    const name = partialName(m.kit_id, m.archive.sha256);
    const held = downloadFolder(dir, m.kit_id, name, o.shared === true, o.owner ?? SELF);
    const partial = join(held, name);
    /**
     * The download is used or refused: nothing of it stays. One another program holds open stays for a later pull, which
     * removes it: waited on for a moment when the pull fails, never once the kit is in place.
     */
    const drop = (ms = heldMs) => removeSoft(held === dir ? partial : held, ms);
    // What the kit takes on this disk, read before a byte downloads: the rest of its download, and the kit unpacked
    // beside it.
    const kitBytes = m.files.reduce((s, f) => s + f.bytes, 0);
    const kept = keptOwn(partial, o.owner ?? SELF);
    try {
      roomFor(held, Math.max(0, m.archive.bytes - Math.max(0, kept)), kitBytes, o.freeBytes ?? freeOn);
    } catch (e) {
      // Nothing kept to resume: the download's own folder this pull just made (Windows) goes with the refusal.
      if (kept === 0) await drop();
      throw e;
    }
    const placesOf = (a: Pick<Awaited<ReturnType<typeof askForKit>>, "url" | "link">): Places => ({ url: archiveUrl(a.url, o.session.base, m.run_id), link: a.link });
    // A later answer gives its addresses and nothing else, and only while it still names this very signed list: a run
    // whose kit changed meanwhile is pulled anew.
    const again = async (): Promise<Places> => {
      const later = await askForKit(o);
      if (later.manifest !== answer.manifest) throw linkOver();
      return placesOf(later);
    };
    let sha: string;
    try {
      sha = await download(placesOf(answer), again, partial, m.archive.bytes, o);
      if (o.signal?.aborted) throw pullStopped();
    } catch (e) {
      // Something other than this pull's download at its name is left as it is.
      if (e instanceof CliError && e.code === "kit_folder_unsafe") throw e;
      // An archive not the signed one goes, and so does a download that holds nothing yet, with its own folder.
      const left = keptOwn(partial, o.owner ?? SELF);
      if ((e instanceof CliError && e.code === "kit_archive_invalid") || left === 0) await drop();
      if (e instanceof CliError && e.code === "kit_pull_stopped") throw pullStopped(left);
      throw e;
    }
    if (sha !== m.archive.sha256) {
      await drop();
      throw new CliError("kit_archive_invalid", "The kit archive's sha256 differs from the signed list.", "refused", writeLast("It was deleted. Run the same kit pull again.", o.id));
    }
    // The staging folder is the kit folder once renamed: private from its first byte unless --shared, whatever the umask.
    mkdirSync(tmp, { mode: modes.folder });
    if (process.platform !== "win32") chmodSync(tmp, modes.folder);
    let u: Unpacked;
    try {
      // On Windows it takes this user's own access list before the first file lands in it, and keeps it once renamed.
      if (!o.shared) ownFolder(tmp);
      if (o.signal?.aborted) throw pullStopped(m.archive.bytes);
      u = unpack(partial, tmp, m, modes, o.unpackWrite);
      writeFileSync(join(tmp, MANIFEST_FILE), answer.manifest, { mode: modes.file });
      writeFileSync(join(tmp, SIGNATURE_FILE), JSON.stringify({ key_id: answer.key_id, signature: answer.signature }) + "\n", { mode: modes.file });
      // The kit's own manifest.json read as every kit step reads it (its programs, its fit), before the kit takes its
      // name: a kit this CLI cannot run is refused here, never answered as pulled and then refused by the next pull.
      readOwn(tmp, m);
      if (o.signal) {
        // Give cancellation queued during the synchronous unpack a turn before replacing a folder.
        await Bun.sleep(0);
        if (o.signal.aborted) throw pullStopped(m.archive.bytes);
      }
      // The kit that changed stays in place until the new one is whole and checked (every file's size and sha256, as
      // unpacked): only then is it moved aside, and it is put back when the new one cannot take its name.
      if (mend) {
        // Once more, since the download can take longer than a start of the kit.
        await notServed();
        const aside = asideName(final);
        if (isStepList(m)) openKitFolders(final, o.shared);
        await whileHeld(() => renameSync(final, aside), heldMs, () => kitInUse("A program on this machine is using the kit folder, so the kit that changed could not be moved aside.", IN_USE_HINT));
        moved = aside;
      }
      try {
        await whileHeld(() => {
          if (o.signal?.aborted) throw pullStopped(m.archive.bytes);
          renameSync(tmp, final);
        }, heldMs, () => kitInUse("A program on this machine held a file of the new kit open, so the kit could not be put in place.", IN_USE_HINT));
      } catch (e) {
        if (moved !== null) {
          const back = moved;
          try {
            await whileHeld(() => renameSync(back, final), heldMs, () => kitInUse("held", IN_USE_HINT));
            moved = null;
          } catch {
            // it stays aside under its own name, whole: the first refusal is what the person reads
          }
        }
        throw e;
      }
      if (isStepList(m)) closeKit(final, o.shared);
    } catch (e) {
      // The first refusal is what the person reads: clearing up never replaces it.
      await removeSoft(tmp, heldMs);
      if (e instanceof CliError && e.code === "kit_pull_stopped") throw e;
      // This machine's own refusal (a program holding a file open, a full disk, a folder it cannot write) keeps the
      // checked download, so the next pull unpacks it with nothing downloaded again. A kit refused leaves nothing.
      const machine = !(e instanceof CliError) || e.exit === "machine" || e.code === "already_started" || e.data?.local_write === true;
      if (!machine) await drop();
      throw forRun(unpackRefused(e, dir, kitBytes, m.run_id), m.run_id);
    }
    // Used: nothing of the download stays, nor what an older pull of this kit left (a download under the name an older
    // rightnow gave it). The kit is in place: a download another program still holds is left for the next pull.
    await drop(0);
    await sweep();
    return { ...base, files: u.files, bytes: u.bytes, already: false, moved_aside: moved };
  });
}
