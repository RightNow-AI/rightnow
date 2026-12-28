import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import { hfLine } from "../core/packages.ts";
import { pathArg } from "../core/files.ts";
import type { Io } from "../core/output.ts";
import { hfHelp, hfStart } from "../hf-line.ts";
import type { StepKit } from "./local.ts";
import { findByDigest, type Piece } from "./step-lay.ts";

/**
 * One more model that the original loads where it is at its best, such as its maker's own guesser. The kit names it and holds
 * nothing of it, and this CLI fetches no weights: the person downloads it with their own access and gives the folder once. Its
 * files are found there by their digests and get the names that the kit gives them.
 */
export interface SecondModel { repo: string; revision: string; /** Its config.json as RightNow wrote it for the kit. */ config: string; files: Piece[] }

const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/, WORD = /^[^\s\p{C}]{0,128}$/u, NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const FILE = /^model(?:-\d{5}-of-\d{5})?\.safetensors$/, CONFIG_MAX = 64 * 1024;
/** What makes a library fetch or run something that the kit does not name: code of a repository, or another place to load from. */
const LOADS = ["automap", "nameorpath", "trustremotecode"], NAMES_LOADS = (k: string): boolean => LOADS.some(x => k.toLowerCase().replaceAll(/[^a-z]/g, "").includes(x));
/** An address, or a place on a machine: from its root, from a home, from a drive, from a share, or a way up. */
const PLACE = /:\/\/|^(?:[/\\~]|[A-Za-z]:[/\\])|(?:^|[/\\])\.\.(?:[/\\]|$)/;
/** Numbers, yes, no, nothing, short words without a blank, and lists or rows of such. Nothing in it is a sentence, a place or a way to load more. */
function plain(v: unknown, deep = 6): boolean {
  if (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return true;
  if (typeof v === "string") return WORD.test(v) && !PLACE.test(v);
  if (typeof v !== "object" || deep === 0) return false;
  const all = Array.isArray(v) ? v : Object.values(v);
  return all.length <= 256 && (Array.isArray(v) || Object.keys(v).every(k => NAME.test(k) && !NAMES_LOADS(k))) && all.every(x => plain(x, deep - 1));
}
const row = (v: unknown, keys: readonly string[]): Record<string, unknown> | null =>
  (typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k)) ? (v as Record<string, unknown>) : null);

/** The member of the kit's own manifest.json. `undefined`: it holds something that is no such model. */
export function readSecond(v: unknown): SecondModel | null | undefined {
  if (v === null || v === undefined) return null;
  const m = row(v, ["repo", "revision", "config", "files"]);
  if (!m || typeof m.repo !== "string" || !REPO.test(m.repo) || typeof m.revision !== "string" || !/^[0-9a-f]{40}$/.test(m.revision)) return undefined;
  if (typeof m.config !== "object" || m.config === null || Array.isArray(m.config) || !plain(m.config) || Buffer.byteLength(JSON.stringify(m.config)) > CONFIG_MAX) return undefined;
  if (!Array.isArray(m.files) || m.files.length < 1 || m.files.length > 256) return undefined;
  const files = m.files.map(f => row(f, ["path", "sha256", "bytes"]));
  if (!files.every(f => f !== null && typeof f.path === "string" && FILE.test(f.path) && typeof f.sha256 === "string" && /^[0-9a-f]{64}$/.test(f.sha256) && Number.isSafeInteger(f.bytes) && (f.bytes as number) >= 1)) return undefined;
  if (new Set(files.map(f => f!.path)).size !== files.length) return undefined;
  return { repo: m.repo, revision: m.revision, config: JSON.stringify(m.config), files: files as unknown as Piece[] };
}

const KEPT = "step-second.json";
export const getSecond = (s: SecondModel, hf?: string): string => hfLine(s.repo, s.revision, hf);
const missing = async (kit: StepKit, s: SecondModel, env: Record<string, string | undefined>, message: string): Promise<CliError> => { const hf = await hfStart(env); return new CliError("model_folder_missing", message, "usage",
  `Nothing was started. This kit was measured beside the original with one more model, ${s.repo}, so a check needs it too. Get it with your own access, then pass its folder once with --second:\n  ${getSecond(s, hf.start)}${hfHelp(hf, "\n")}`,
  { data: { second: { repo: s.repo, revision: s.revision }, kit_dir: kit.dir } }); };

/** What tells whether the folder is still as it was when every file was held to the kit. */
const print = (s: SecondModel, found: readonly Piece[]): string | null => {
  try {
    return createHash("sha256").update(JSON.stringify([s, found.map(f => { const x = statSync(f.from!); return [f.from, x.size, x.mtimeMs, x.ctimeMs, x.ino]; })])).digest("hex");
  } catch { return null; }
};

/** A second model already supplied on this computer. A changed folder needs a fresh check. */
export function savedSecond(s: SecondModel, work: string): Piece[] | "changed" | null {
  try {
    const kept = JSON.parse(readFileSync(join(work, KEPT), "utf8")) as { found: Piece[]; print: string };
    if (!Array.isArray(kept.found) || typeof kept.print !== "string") return null;
    return kept.found.length === s.files.length && s.files.every((f, i) => f.path === kept.found[i]?.path && f.sha256 === kept.found[i]?.sha256) &&
      print(s, kept.found) === kept.print ? kept.found : "changed";
  } catch { return null; }
}

/**
 * The second model's files on this machine, or null for a kit without one. A folder that was given once is kept beside the
 * kit's results, on this machine alone, so the next check and the server need no word for it.
 */
export async function secondOf(kit: StepKit, given: string | undefined, work: string, io: Io, env: Record<string, string | undefined> = process.env): Promise<Piece[] | null> {
  const s = kit.step.second;
  if (s === null) {
    if (given !== undefined) throw usage("This kit needs no second model, so --second has nothing to name.", "Nothing was started. Leave it out.");
    return null;
  }
  if (given === undefined) {
    const saved = savedSecond(s, work);
    if (Array.isArray(saved)) return saved;
    throw await missing(kit, s, env, saved === "changed" ? "The second model's folder changed since it was last read." : "This kit's own check needs a second model.");
  }
  let folder: string;
  try { folder = realpathSync(pathArg(given)); } catch { throw await missing(kit, s, env, "The folder given with --second does not exist on this machine."); }
  if (!io.json) io.err("Looking for the second model's files by what is in them.");
  const { found, missing: gone } = await findByDigest(s.files, folder, io.signal);
  if (gone > 0) throw await missing(kit, s, env, `The folder given with --second lacks ${gone} of the second model's ${s.files.length} files.`);
  const now = print(s, found);
  if (now !== null) try { writeFileSync(join(work, KEPT), JSON.stringify({ found, print: now }), { mode: 0o600 }); } catch { /* It is asked for again next time. */ }
  return found;
}
