import { closeSync, existsSync, ftruncateSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { isLoopback, USER_AGENT } from "../api/client.ts";
import { CliError, forRun, tellPerson } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { event, type Io } from "../core/output.ts";
import { colourOn, marks, paintLines } from "../core/style.ts";
import { authed, type Session } from "../auth/session.ts";
import { verifyManifest, KIT_KEYS } from "./keys.ts";
import { checkManifest, ID, type Manifest } from "./manifest.ts";
import { reportPullRefusal } from "./report.ts";
import { diskError, unpack } from "./tar.ts";

/**
 * `rightnow kit pull`: fetch a paid kit's signed list, check the signature against a pinned key BEFORE anything is
 * downloaded, download the archive (resuming a broken download with Range), check its sha256, unpack it safely into a
 * fresh folder, then move the folder into place in one rename. The archive host gets no token: its URL is signed, and
 * the CLI takes it only from RightNow's kit storage (ARCHIVE_HOSTS) over HTTPS, so no answer can send a download elsewhere.
 */

export const MANIFEST_FILE = ".rightnow-manifest.json";
export const SIGNATURE_FILE = ".rightnow-signature.json";

/** A download's size as a person reads it: kB under a megabyte, then MB, then GB, one decimal. */
function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${bytes > 0 ? Math.max(1, Math.round(bytes / 1e3)) : 0} kB`;
}

/** Back to the start of the line and erase it, so the line is drawn again where it is: a terminal only. Never a row up. */
const REDRAW = "\r\u001b[2K";

/** Where a terminal's progress line is drawn: stderr itself, with no newline added, and its width when it is known. */
export interface ProgressTerminal {
  write(s: string): void;
  columns(): number | undefined;
}

const STDERR: ProgressTerminal = {
  write: (s) => {
    process.stderr.write(s);
  },
  columns: () => process.stderr.columns,
};

/** The download's progress callback, and `end`: a line still drawn on the terminal is finished with its newline. */
export type DownloadProgress = ((done: number, total: number) => void) & { end(): void };

/**
 * A download's progress for `io`: one {event:"download", percent} each 10% (under --json on stderr, over MCP a progress
 * notification). A person reads one line on stderr. On a terminal it is drawn again in place as the bytes come (a
 * carriage return and an erased line, cut to the terminal's width so it never wraps), and it ends with the done mark
 * and its newline; `end` finishes a line left open, so no other line is ever printed onto it. In a pipe it is written
 * once, when the download starts, with no escape code.
 */
export function downloadEvents(io: Io, term: ProgressTerminal = STDERR): DownloadProgress {
  let shown = -1;
  let drawn = -1;
  let open = false;
  const on = (done: number, total: number) => {
    const pct = total > 0 ? Math.floor((done / total) * 10) * 10 : 0;
    if (pct !== shown) {
      shown = pct;
      event(io, { event: "download", percent: pct });
    }
    if (io.json) return;
    const m = marks();
    const live = io.tty?.err === true && process.env.TERM !== "dumb";
    if (!live) {
      if (drawn < 0) io.err(`${m.going} Downloading the kit, ${sizeText(total)}`);
      drawn = 0;
      return;
    }
    const whole = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
    if (whole === drawn) return;
    const finished = whole >= 100;
    const line = finished ? `${m.done} Downloaded the kit, ${sizeText(total)}` : `${m.going} Downloading the kit  ${whole}%  ${sizeText(done)} of ${sizeText(total)}`;
    // Cut to one character under the terminal's width: a line that wrapped would leave its first row behind.
    const width = term.columns();
    const fit = width !== undefined && width > 1 && line.length >= width ? line.slice(0, width - 1) : line;
    term.write(`${drawn < 0 ? "" : REDRAW}${paintLines(fit, colourOn(true))}${finished ? "\n" : ""}`);
    open = !finished;
    drawn = whole;
  };
  return Object.assign(on, {
    end: () => {
      if (!open) return;
      open = false;
      term.write("\n");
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
  /** A kit folder found changed since it was pulled is moved here, and the kit is downloaded again in its place. */
  moved_aside: string | null;
  order: Manifest["order"];
}

export interface PullOptions {
  session: Session;
  id: string;
  dir: string;
  keys?: Readonly<Record<string, string>>;
  /** Called as the bytes come; its `end`, when it has one, is called once the download stops, finished or not. */
  progress?: ((done: number, total: number) => void) & { end?(): void };
  /** A stop from outside (the MCP client cancelling the call): the download ends, and the next pull resumes it. */
  signal?: AbortSignal;
  /** Tests only: how long a download may sit with no bytes before it is dropped and resumed. */
  idleMs?: number;
  /** Tests only: the base of the wait between tries of a download (500 ms, doubled each try, at most 8 s). */
  backoffMs?: number;
  /** Tests only: how each downloaded part is written to the partial file. */
  writeChunk?: (fd: number, part: Uint8Array) => void;
}

/**
 * Where the API's signed kit links may point, each matched exactly: the storage host they point at today (V4 signed URLs
 * that live 600 s), and RightNow's own name in front of it, so a buyer's firewall rule names a host of ours and
 * outlives a storage move. Both stay for at least one release, so kits already delivered and older CLIs keep pulling.
 * The kit's files are checked against its signed list whichever host serves them.
 */
export const ARCHIVE_HOSTS: readonly string[] = ["storage.googleapis.com", "kits.rightnowai.co"];

/**
 * The kit archive's address: HTTPS on RightNow's kit storage host, or, for a self-test against an API on this machine,
 * plain HTTP on this machine. Anything else is refused before a byte is fetched.
 */
export function archiveUrl(raw: string, base: string, runId: string): URL {
  const refused = () => new CliError("kit_url_refused", "The kit's download address is not RightNow's kit storage over HTTPS, so nothing was downloaded.", "refused", tellPerson(runId));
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

async function sha256File(path: string): Promise<string> {
  const h = new Bun.CryptoHasher("sha256");
  for await (const part of Bun.file(path).stream()) h.update(part);
  return h.digest("hex");
}

const pullStopped = () => new CliError("kit_pull_stopped", "The kit download was stopped before it finished.", "failed", "Run the same command again. It resumes where it stopped.");

async function download(url: URL, partial: string, total: number, o: PullOptions): Promise<void> {
  try {
    await downloadTo(url, partial, total, o);
  } finally {
    // A progress line still drawn on a terminal gets its newline before anything else is printed (an error included).
    o.progress?.end?.();
  }
}

async function downloadTo(url: URL, partial: string, total: number, o: PullOptions): Promise<void> {
  let have = existsSync(partial) ? statSync(partial).size : 0;
  if (have > total) {
    rmSync(partial, { force: true });
    have = 0;
  }
  const write = o.writeChunk ?? ((fd: number, part: Uint8Array) => void writeSync(fd, part));
  // Tries made, and tries whose request never got an answer from the download host.
  let tries = 0;
  let unreached = 0;
  for (let attempt = 0; have < total && attempt < 5; attempt++) {
    if (attempt > 0) await Bun.sleep(Math.min(8000, (o.backoffMs ?? 500) * 2 ** attempt));
    if (o.signal?.aborted) throw pullStopped();
    const ctl = new AbortController();
    const idleMs = o.idleMs ?? 60_000;
    let idle = setTimeout(() => ctl.abort(), idleMs);
    const headers: Record<string, string> = { "User-Agent": USER_AGENT };
    if (have > 0) headers.Range = `bytes=${have}-`;
    let res: Response;
    tries++;
    try {
      res = await fetch(url, { headers, redirect: "error", signal: o.signal ? AbortSignal.any([ctl.signal, o.signal]) : ctl.signal });
    } catch {
      clearTimeout(idle);
      if (o.signal?.aborted) throw pullStopped();
      unreached++;
      continue;
    }
    // An expired V4 signed link answers 400 on Cloud Storage (403 and 410 elsewhere).
    if (res.status === 400 || res.status === 403 || res.status === 410) {
      clearTimeout(idle);
      throw new CliError("kit_url_expired", "The kit's download link expired.", "network", "Run the same kit pull again. It asks for a new link and resumes where it stopped.");
    }
    if (res.status === 206) {
      const range = res.headers.get("Content-Range") ?? "";
      if (!range.startsWith(`bytes ${have}-`)) {
        clearTimeout(idle);
        throw new CliError("kit_download_bad", "The download resumed at the wrong place.", "network", "Run the command again.");
      }
    } else if (res.status === 200) {
      have = 0;
    } else {
      clearTimeout(idle);
      if (res.status >= 500 || res.status === 429) continue;
      throw new CliError("kit_download_bad", `The kit's download answered ${res.status}.`, "network");
    }
    let fd: number;
    try {
      fd = openSync(partial, have === 0 ? "w" : "a", 0o600);
      if (have === 0) ftruncateSync(fd, 0);
    } catch (e) {
      // This machine refused the partial file: thrown as it is, with no timer left running.
      clearTimeout(idle);
      throw e;
    }
    try {
      if (!res.body) continue;
      for await (const part of res.body) {
        clearTimeout(idle);
        idle = setTimeout(() => ctl.abort(), idleMs);
        if (have + part.length > total) throw new CliError("kit_archive_invalid", "The kit archive is larger than its signed size.", "refused");
        write(fd, part);
        have += part.length;
        o.progress?.(have, total);
      }
    } catch (e) {
      if (e instanceof CliError) {
        rmSync(partial, { force: true });
        throw e;
      }
      // A full disk or a folder this user cannot write stops the pull at once. What was downloaded stays: once there
      // is room, the next pull resumes from it.
      if (diskError(e)) throw e;
      // Stopped from outside: what was downloaded stays, for the next pull to resume.
      if (o.signal?.aborted) throw pullStopped();
      // the connection dropped: the next attempt resumes from `have`
    } finally {
      clearTimeout(idle);
      closeSync(fd);
    }
  }
  if (have === total) return;
  // Not one try reached the download host and nothing is here to resume: the host is named, so a firewall or a
  // proxy that lets RightNow through but not the kit's host can be told apart from a dropped download.
  if (have === 0 && tries > 0 && unreached === tries) {
    throw new CliError("network", `Could not reach the kit's download host ${url.hostname}.`, "network", `Nothing was downloaded. Allow https://${url.hostname} through this machine's firewall or proxy, then run the same command again.`, { data: { host: url.hostname } });
  }
  throw new CliError("kit_download_incomplete", "The kit download did not finish.", "network", "Run the same command again. It resumes where it stopped.");
}

/**
 * A pull that refuses the kit (its signature, its key, its signed list or its archive) tells RightNow which of those it
 * was, as one closed code (kit/report.ts), before the refusal is thrown as it was, with data.reported added.
 */
export async function pullKit(o: PullOptions): Promise<Pulled> {
  if (!ID.test(o.id)) throw new CliError("usage", "That is not a run id.", "usage");
  try {
    return await pullChecked(o);
  } catch (e) {
    throw await reportPullRefusal(e, o.session, o.id);
  }
}

async function pullChecked(o: PullOptions): Promise<Pulled> {
  const r = await authed<Partial<KitAnswer>>(o.session, { method: "GET", path: `/optimizations/${o.id}/kit` });
  const a = r.body ?? {};
  if (typeof a.manifest !== "string" || typeof a.signature !== "string" || typeof a.key_id !== "string" || typeof a.url !== "string" || a.manifest.length > 64 * 1024 * 1024) {
    throw new CliError("server", "The server's kit answer was not complete.", "network");
  }
  // The signed bytes are the manifest string as UTF-8, exactly as the server sent it.
  let m: Manifest;
  try {
    verifyManifest(Buffer.from(a.manifest, "utf8"), a.signature, a.key_id, o.keys ?? KIT_KEYS);
    let parsed: unknown;
    try {
      parsed = JSON.parse(a.manifest);
    } catch {
      throw new CliError("kit_manifest_invalid", "The kit's signed list is not JSON.", "refused", tellPerson());
    }
    m = checkManifest(parsed);
  } catch (e) {
    // The person asked for this run: its id goes into the report.
    throw forRun(e, o.id);
  }
  if (m.run_id !== o.id) throw new CliError("kit_manifest_invalid", "The signed kit belongs to another run.", "refused", `Nothing was downloaded. ${tellPerson(o.id)}`);
  const answer: KitAnswer = { manifest: a.manifest, signature: a.signature, key_id: a.key_id, url: a.url };

  const dir = resolve(pathArg(o.dir));
  mkdirSync(dir, { recursive: true });
  // Loaded here: local.ts reads this file's names, so a static import would be a cycle.
  const { openKit, withPullLock } = await import("./local.ts");
  const final = join(dir, `kit-${m.kit_id}`);
  const base = { kit_dir: final, kit_id: m.kit_id, run_id: m.run_id, order: m.order };
  const already = (): Pulled => ({ ...base, files: m.files.length, bytes: m.files.reduce((s, f) => s + f.bytes, 0), already: true, moved_aside: null });
  const another = () => new CliError("exists", "Another kit is already in that folder under the same name.", "refused", "Choose another --dir.");
  // A kit already in place is answered before the lock and with no write, so a pull again into a folder this user
  // cannot write (a read-only mount, a folder another user pulled into) still answers already. It is the lock's check
  // below, read only. The kit folder appears by one rename, so one read whole here is complete. None yet, a changed
  // one, and one that went missing while it was read (another pull moving it aside) wait for the lock.
  let inPlace: string | null;
  try {
    inPlace = readFileSync(join(final, MANIFEST_FILE), "utf8");
  } catch {
    inPlace = null;
  }
  if (inPlace !== null && inPlace !== answer.manifest) throw another();
  if (inPlace !== null) {
    const kept = await openKit(final, o.keys ?? KIT_KEYS).then(
      () => true,
      (e) => e instanceof CliError && e.code !== "kit_changed" && e.code !== "kit_not_found",
    );
    if (kept) return already();
  }
  // One pull of this kit into this folder at a time: they share the partial download and the unpack folder.
  return withPullLock(dir, m.kit_id, async (): Promise<Pulled> => {
    let moved: string | null = null;
    if (existsSync(final)) {
      const prior = existsSync(join(final, MANIFEST_FILE)) ? readFileSync(join(final, MANIFEST_FILE), "utf8") : null;
      if (prior !== answer.manifest) throw another();
      // The same kit: kept as it is when it still matches its signed list. One that changed is moved aside, never
      // deleted, and pulled again in its place, so the kit_changed hint (pull it again) ends the loop.
      let changed = false;
      try {
        await openKit(final, o.keys ?? KIT_KEYS);
      } catch (e) {
        changed = e instanceof CliError && e.code === "kit_changed";
      }
      if (!changed) return already();
      moved = `${final}.changed-${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
      renameSync(final, moved);
    }

    const partial = join(dir, `.kit-${m.kit_id}.tar.partial`);
    await download(archiveUrl(answer.url, o.session.base, m.run_id), partial, m.archive.bytes, o);
    if ((await sha256File(partial)) !== m.archive.sha256) {
      rmSync(partial, { force: true });
      throw new CliError("kit_archive_invalid", "The kit archive's sha256 differs from the signed list.", "refused", `It was deleted. Run the command again. ${tellPerson(o.id, "If it repeats")}`);
    }
    const tmp = join(dir, `.kit-${m.kit_id}.tmp`);
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { mode: 0o755 });
    try {
      const u = unpack(partial, tmp, m);
      writeFileSync(join(tmp, MANIFEST_FILE), answer.manifest, { mode: 0o644 });
      writeFileSync(join(tmp, SIGNATURE_FILE), JSON.stringify({ key_id: answer.key_id, signature: answer.signature }) + "\n", { mode: 0o644 });
      renameSync(tmp, final);
      rmSync(partial, { force: true });
      return { ...base, files: u.files, bytes: u.bytes, already: false, moved_aside: moved };
    } catch (e) {
      rmSync(tmp, { recursive: true, force: true });
      rmSync(partial, { force: true });
      throw forRun(e, m.run_id);
    }
  });
}
