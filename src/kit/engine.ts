import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Next } from "../core/output.ts";
import type { Manifest } from "./manifest.ts";
import { onlyMine, SELF, type Owner } from "./owner.ts";

/**
 * Where the engine build a kit was made for comes from: a public image by its digest, and the engine's own wheels folder.
 * A build between two releases cannot be installed by its version alone, so a person whose engine differs needs one exact
 * line. Both are optional, each in one strict shape, and read in three places (openKit): the signed list, the kit's own
 * manifest.json, and what RightNow answered beside the kit when it was pulled (ENGINE_FILE). The first two are signed: once
 * either of them names either member, the answer is not read at all. The answer is not signed, and whoever hands on a copy
 * of the folder can write it, so it may name only an image the engines' makers publish (ANSWERED_REPOS).
 * rightnow prints the lines and never runs one: installing an engine is the person's to do.
 */
export interface EngineSource {
  /** `<repository>@sha256:<64 hex>`: an image by its digest, never by a tag. */
  image: string | null;
  /** `https://wheels.vllm.ai/<40 hex>/`: the engine's own wheels of one commit. */
  wheels: string | null;
}

/** The engine source a kit opens with, and whether a signed place says it: only a signed line is ever a next step. */
export interface KitEngine extends EngineSource {
  signed: boolean;
}

/** A repository of lowercase words split by slashes, each starting with a letter or a digit, then the digest: never a tag, a port or a scheme. */
const IMAGE = /^[a-z0-9][a-z0-9._-]{0,62}(?:\/[a-z0-9][a-z0-9._-]{0,62}){0,3}@sha256:[0-9a-f]{64}$/;
const WHEELS = /^https:\/\/wheels\.vllm\.ai\/[0-9a-f]{40}\/$/;

export const isEngineImage = (v: unknown): v is string => typeof v === "string" && IMAGE.test(v);
export const isEngineWheels = (v: unknown): v is string => typeof v === "string" && WHEELS.test(v);

/**
 * The only images an answer that is not signed may name: the public repositories of the engines' own makers, each matched
 * whole, as the wheels' host is. A signed place may name any repository.
 */
export const ANSWERED_REPOS: readonly string[] = ["vllm/vllm-openai", "lmsysorg/sglang"];

const NONE: EngineSource = { image: null, wheels: null };
const fields = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Whether a place carries either member, null included: the packer writes null for one it knows it leaves out. */
export const saysEngine = (v: unknown): boolean => "engine_image" in fields(v) || "engine_wheels" in fields(v);

/** The two members of a signed place; null when it carries neither. A member that fails its shape reads as null. */
export function signedEngine(v: unknown): EngineSource | null {
  const o = fields(v);
  return saysEngine(o) ? { image: isEngineImage(o.engine_image) ? o.engine_image : null, wheels: isEngineWheels(o.engine_wheels) ? o.engine_wheels : null } : null;
}

/** The two members of an answer that is not signed: one that fails its shape, or an image of another repository, is dropped, so it is never kept or printed. */
export function answeredMembers(v: unknown): EngineSource {
  const e = signedEngine(v) ?? NONE;
  return { image: e.image !== null && ANSWERED_REPOS.includes(e.image.slice(0, e.image.indexOf("@"))) ? e.image : null, wheels: e.wheels };
}

/** The signed places, first to last, each member from the first that names it; `answer` only when neither carries one. */
export function kitEngine(places: readonly (EngineSource | null)[], answer: () => EngineSource): KitEngine {
  const said = places.filter((p) => p !== null);
  if (said.length === 0) return { ...answer(), signed: false };
  const of = (k: keyof EngineSource) => said.find((p) => p[k] !== null)?.[k] ?? null;
  return { image: of("image"), wheels: of("wheels"), signed: true };
}

/**
 * What RightNow answered beside the kit when it was pulled, in the kit folder: kit check reads it with no network, and a
 * copy of the folder carries it. It is not signed, so it is read only as a plain file only this user can write, and only
 * what an answer may say counts (answeredMembers).
 */
export const ENGINE_FILE = ".rightnow-engine.json";
const ENGINE_FILE_MAX = 4096;

/**
 * Keep what RightNow answers now, in place of what was kept: a corrected answer replaces a wrong one, and one that names
 * nothing leaves no file. Written whole beside its final name, then renamed over it.
 */
export function keepEngine(dir: string, e: EngineSource, mode = 0o600): void {
  const path = join(dir, ENGINE_FILE);
  if (e.image === null && e.wheels === null) return rmSync(path, { force: true });
  const kept = keptEngine(dir);
  if (kept.image === e.image && kept.wheels === e.wheels) return;
  rmSync(`${path}.new`, { force: true });
  writeFileSync(`${path}.new`, `${JSON.stringify({ ...(e.image !== null ? { engine_image: e.image } : {}), ...(e.wheels !== null ? { engine_wheels: e.wheels } : {}) })}\n`, { mode });
  renameSync(`${path}.new`, path);
}

/** The kept answer of the kit in `dir`; nothing when there is none, it does not read, or another account could have written it. */
export function keptEngine(dir: string, owner: Owner = SELF): EngineSource {
  try {
    const path = join(dir, ENGINE_FILE);
    const st = owner.lstat(path);
    if (!st.isFile() || st.isSymbolicLink() || st.size > ENGINE_FILE_MAX || !onlyMine(st, owner)) return NONE;
    return answeredMembers(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return NONE;
  }
}

/**
 * The exact lines that get the engine a kit was made for, the image first: one for each place the kit names, null when it
 * names none. The wheels are vLLM's, so that line is for a kit made on vLLM alone. Every word comes from a shape the CLI
 * checked, with no space in it, so a line pastes as it is.
 */
export function engineInstall(order: Pick<Manifest["order"], "engine" | "engine_version">, e: EngineSource): string[] | null {
  const lines = [
    ...(e.image !== null ? [`docker pull ${e.image}`] : []),
    ...(e.wheels !== null && order.engine === "vllm" ? [`pip install "vllm==${order.engine_version}" --extra-index-url ${e.wheels}`] : []),
  ];
  return lines.length > 0 ? lines : null;
}

/** The lines a step gives, and whether a signed place names them, as its data says both. */
export interface EngineLines {
  engine_install: string[];
  engine_install_signed: boolean;
}

/**
 * Those lines as next steps, only when a signed place names them: `next` holds what an agent may run as it is. No rightnow
 * command and no MCP tool, so an agent shows them and the person says yes first.
 */
export const installSteps = (e: Partial<EngineLines> | null | undefined): Next[] =>
  (e?.engine_install_signed === true ? e.engine_install ?? [] : []).map((l) => ({ argv: l.replace(/"/g, "").split(" "), tool: null, arguments: {} }));
