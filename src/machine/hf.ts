import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/**
 * The Hugging Face hub's cache on this machine, read with the file system alone: no network, no hub library, no other
 * program. A weights file is never opened, only its size read. Nothing here is sent anywhere, and a folder an environment
 * variable names is reported by that variable's name, never its value (machine/doctor.ts).
 */

type Env = Record<string, string | undefined>;

/** Where a cache folder came from: the variable that names it, or the hub's own default under the home folder. */
export type HfRootFrom = "HF_HUB_CACHE" | "HF_HOME" | "XDG_CACHE_HOME" | "default";

/** The hub's cache folders, in the order the hub itself reads them, each with where it came from. */
export function hfRoots(env: Env, home = homedir()): { path: string; from: HfRootFrom }[] {
  const roots: { path: string; from: HfRootFrom }[] = [];
  if (env.HF_HUB_CACHE) roots.push({ path: resolve(env.HF_HUB_CACHE), from: "HF_HUB_CACHE" });
  if (env.HF_HOME) roots.push({ path: join(resolve(env.HF_HOME), "hub"), from: "HF_HOME" });
  if (env.XDG_CACHE_HOME && isAbsolute(env.XDG_CACHE_HOME)) roots.push({ path: join(env.XDG_CACHE_HOME, "huggingface", "hub"), from: "XDG_CACHE_HOME" });
  roots.push({ path: join(home, ".cache", "huggingface", "hub"), from: "default" });
  return roots;
}

/**
 * A Hugging Face model id as the hub takes it: org/name, each part letters, digits, `_`, `.` and `-`, 96 at most,
 * starting and ending with a letter, digit or `_`, with no `--` or `..` and no `.git` at the end (the hub's own
 * validate_repo_id rules). The cache folder is named from it, so nothing else is read.
 */
const PART = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,94}[A-Za-z0-9_])?$/;

const modelPart = (p: string): boolean => PART.test(p) && !p.includes("--") && !p.includes("..");

export const singleName = (name: string): boolean => modelPart(name) && !name.endsWith(".git");

export function isModelId(v: string): boolean {
  const parts = v.split("/");
  if (parts.length !== 2) return false;
  return parts.every(modelPart) && !v.endsWith(".git");
}

/** Pages of the hub that stand where a model's owner would. */
const NOT_OWNERS = new Set(["api", "blog", "collections", "datasets", "docs", "learn", "models", "organizations", "papers", "posts", "settings", "spaces", "tasks"]);
/** One of the hub's two hosts and a model's page there: the page itself, its files (tree) or one of them (blob, resolve), with what the browser put behind it. */
const MODEL_PAGE = /^(?:https:\/\/)?(?:huggingface|hf)\.co\/([^/?#\s]+)\/([^/?#\s]+)(?:\/(?:tree|blob|resolve)\/([^/?#\s]+)(?:\/[^?#\s]*)?)?\/?(?:[?#]\S*)?$/;
/**
 * The model that an address of its Hugging Face page names, or its plain name with a slash at the end. The branch main is
 * what every check reads by itself, so it names no revision. A full commit is the revision. Any other branch, tag or
 * short commit moves or can mean two, so it is left out, and `left_out` says that. null: anything else, which is read as
 * it was typed.
 */
export function modelOfLink(v: string, allowSingle = false): { model: string; revision?: string; left_out?: true } | null {
  if (allowSingle) {
    const name = /^(?:https:\/\/)?(?:huggingface|hf)\.co\/([^/?#\s]+)\/?(?:[?#]\S*)?$/.exec(v)?.[1];
    if (name && !NOT_OWNERS.has(name) && singleName(name)) return { model: name };
  }
  const m = MODEL_PAGE.exec(v) ?? /^([^/?#\s]+)\/([^/?#\s]+)\/$/.exec(v);
  const model = m && `${m[1]}/${m[2]}`;
  if (!m || !model || NOT_OWNERS.has(m[1]!) || !isModelId(model)) return null;
  const named = m[3];
  return { model, ...(named !== undefined && named !== "main" && (/^[0-9a-f]{40}$/.test(named) ? { revision: named } : { left_out: true as const })) };
}

/** Doctor must never replace a named commit with the default snapshot. */
export function doctorModel(name: string): { model: string; revision?: string } | null {
  const commit = /^((?:https:\/\/)?(?:huggingface|hf)\.co\/[^/?#]+\/[^/?#]+)\/commit\/([0-9a-f]{40})\/?(?:[?#]\S*)?$/.exec(name);
  const link = modelOfLink(commit ? commit[1] + "/tree/" + commit[2] : name);
  if (link) return link.left_out ? null : link;
  const [model, revision, extra] = name.split("@");
  if (!model || !isModelId(model) || extra !== undefined || (revision !== undefined && !/^[0-9a-f]{40}$/.test(revision))) return null;
  return { model, revision };
}

/** The most entries read in one snapshot, and how deep: a model folder holds tens of files, never thousands. */
const MAX_ENTRIES = 10_000;
const MAX_DEPTH = 3;
/** The largest model.safetensors.index.json read: its weight_map names each shard. */
const MAX_INDEX = 64 * 1024 * 1024;
const SHARD = /^[A-Za-z0-9._-]+\.safetensors$/;

export interface HfLocal {
  /** The model's folder is in one of the cache folders. */
  found: boolean;
  /** Which cache folder holds it, by the variable's name. */
  from: HfRootFrom | null;
  /** The snapshot read: a requested commit, otherwise refs/main or the newest snapshot folder. */
  revision: string | null;
  config: boolean;
  safetensors: number;
  /** Shards model.safetensors.index.json names that are not in the snapshot. */
  missing_shards: number;
  /** Links in the snapshot whose file is not there. */
  dangling: number;
  /** A download that did not finish left a blobs/*.incomplete file. */
  incomplete: boolean;
  /** The bytes of every file in the snapshot, each blob counted once. */
  bytes: number;
}

const NOT_FOUND: HfLocal = { found: false, from: null, revision: null, config: false, safetensors: 0, missing_shards: 0, dangling: 0, incomplete: false, bytes: 0 };

/** The model's folder in `root`: models--<org>--<name>, else the same name in another case (the hub's ids ignore case). */
export function modelFolder(root: string, id: string, unread?: () => void): string | null {
  const want = `models--${id.replace("/", "--")}`;
  if (existsSync(join(root, want))) return join(root, want);
  try {
    const hit = readdirSync(root).find((n) => n.toLowerCase() === want.toLowerCase());
    return hit ? join(root, hit) : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") unread?.();
    return null;
  }
}

/** An explicit commit stands alone. Otherwise use refs/main or the newest snapshot folder by its time. */
function snapshotOf(folder: string, unread?: () => void, revision?: string): { path: string; revision: string } | null {
  if (revision !== undefined) {
    if (!/^[0-9a-f]{40}$/.test(revision)) return null;
    const path = join(folder, "snapshots", revision);
    try {
      if (lstatSync(path).isDirectory()) return { path, revision };
      unread?.();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") unread?.();
    }
    return null;
  }
  try {
    const ref = join(folder, "refs", "main"), info = unread && lstatSync(ref);
    const main = !info || (info.isFile() && info.size <= 1024) ? readFileSync(ref, "utf8").trim() : "";
    if (!main) unread?.();
    if (/^[0-9a-f]{40}$/.test(main) && existsSync(join(folder, "snapshots", main))) return { path: join(folder, "snapshots", main), revision: main };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") unread?.();
  }
  try {
    const snaps = readdirSync(join(folder, "snapshots"))
      .filter((n) => /^[A-Za-z0-9._-]{1,96}$/.test(n))
      .map((n) => ({ n, t: statSync(join(folder, "snapshots", n)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    return snaps[0] ? { path: join(folder, "snapshots", snaps[0].n), revision: snaps[0].n } : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") unread?.();
    return null;
  }
}

/** The shard names model.safetensors.index.json lists in its weight_map, each once; empty when there is none. */
function indexShards(snapshot: string): string[] {
  const path = join(snapshot, "model.safetensors.index.json");
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > MAX_INDEX) return [];
    const map = (JSON.parse(readFileSync(path, "utf8")) as { weight_map?: unknown }).weight_map;
    if (typeof map !== "object" || map === null) return [];
    return [...new Set(Object.values(map as Record<string, unknown>).filter((v): v is string => typeof v === "string" && SHARD.test(v)))];
  } catch {
    return [];
  }
}

/** The largest config.json read. */
const MAX_CONFIG = 4 * 1024 * 1024;
/** The model's own config.json in the local cache, or null: not here, or not one object. */
export function hfConfig(id: string, env: Env): Record<string, unknown> | null {
  for (const root of hfRoots(env)) {
    const folder = modelFolder(root.path, id);
    if (!folder) continue;
    const snap = snapshotOf(folder);
    if (!snap) return null;
    try {
      const path = join(snap.path, "config.json"), st = statSync(path), v: unknown = st.isFile() && st.size <= MAX_CONFIG ? JSON.parse(readFileSync(path, "utf8")) : null;
      return typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
    } catch { return null; }
  }
  return null;
}

/**
 * The model's weights in the local cache: whether it is there, which snapshot, config.json, how many safetensors files,
 * shards its index names that are missing, links whose file is gone, an unfinished download, and the bytes on disk.
 */
export function hfLocal(id: string, env: Env, inspect?: {
  roots: ReturnType<typeof hfRoots>;
  snapshot(at: string): void;
  file(name: string, real: string, bytes: number, identity: string): void;
  partial(): void;
}, revision?: string): HfLocal {
  for (const root of inspect?.roots ?? hfRoots(env)) {
    const folder = modelFolder(root.path, id, inspect?.partial);
    if (!folder) continue;
    const snap = snapshotOf(folder, inspect?.partial, revision);
    if (revision !== undefined && !snap) continue;
    let incomplete = false;
    // Unfinished blobs in the shared store may belong to another revision.
    if (revision === undefined) try {
      incomplete = readdirSync(join(folder, "blobs")).some((n) => n.endsWith(".incomplete"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") inspect?.partial();
    }
    if (!snap) return { ...NOT_FOUND, found: true, from: root.from, incomplete };
    inspect?.snapshot(snap.path);
    const seen = new Set<string>();
    const names = new Set<string>();
    let entries = 0;
    let bytes = 0;
    let dangling = 0;
    let safetensors = 0;
    const walk = (dir: string, depth: number, rel: string) => {
      let list: string[];
      try {
        list = readdirSync(dir);
      } catch {
        inspect?.partial();
        return;
      }
      for (const n of list) {
        if (++entries > MAX_ENTRIES) { inspect?.partial(); return; }
        const p = join(dir, n);
        const name = rel ? `${rel}/${n}` : n;
        let st;
        try {
          st = statSync(p); // follows a link into blobs/
        } catch {
          try {
            if (lstatSync(p).isSymbolicLink()) dangling++;
            else inspect?.partial();
          } catch {
            // gone while it was read
            inspect?.partial();
          }
          continue;
        }
        if (st.isDirectory()) {
          if (inspect) {
            try { if (lstatSync(p).isSymbolicLink()) { inspect.partial(); continue; } }
            catch { inspect.partial(); continue; }
          }
          if (depth < MAX_DEPTH) walk(p, depth + 1, name);
          else inspect?.partial();
          continue;
        }
        if (!st.isFile()) continue;
        names.add(name);
        if (n.endsWith(".safetensors")) safetensors++;
        let real = p;
        try {
          real = realpathSync(p);
        } catch {
          if (inspect) { inspect.partial(); continue; }
        }
        const identity = inspect && st.ino ? st.dev + ":" + st.ino : real;
        inspect?.file(name, real, st.size, identity);
        if (seen.has(identity)) continue;
        seen.add(identity);
        bytes += st.size;
      }
    };
    walk(snap.path, 1, "");
    const missing = inspect ? 0 : indexShards(snap.path).filter((s) => !names.has(s)).length;
    return { found: true, from: root.from, revision: snap.revision, config: names.has("config.json"), safetensors, missing_shards: missing, dangling, incomplete, bytes };
  }
  return NOT_FOUND;
}

/** Bytes free on the disk that holds `path` (or its nearest folder that exists), for this user; null when not read. */
export type StatFs = (path: string) => { bavail: number | bigint; bsize: number | bigint };

export function freeBytes(path: string, statfs: StatFs, exact = false): number | null {
  let p = resolve(path);
  // A named kit destination is an existing directory. A missing mount must
  // never fall back to the parent drive's free space.
  for (let i = 0; !exact && i < 64 && !existsSync(p); i++) {
    const up = resolve(p, "..");
    if (up === p) break;
    p = up;
  }
  try {
    const s = statfs(p);
    const free = Number(s.bavail) * Number(s.bsize);
    return Number(s.bsize) > 0 && Number.isSafeInteger(free) && free >= 0 ? free : null;
  } catch {
    return null;
  }
}
