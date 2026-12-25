import type { Next } from "../core/output.ts";
import type { Manifest } from "./manifest.ts";

/**
 * Where the engine build a kit was made for comes from: a public image by its digest, and the engine's own wheels folder.
 * A build between two releases cannot be installed by its version alone, so a person whose engine differs needs one exact
 * line. The outer signed list alone can supply either member. The inner manifest.json supplies neither, and nothing that
 * lies beside the kit does.
 * Every image suggestion needs an exact digest and an approved repository (ANSWERED_REPOS).
 * rightnow prints the lines and never runs one: installing an engine is the person's to do.
 */
export interface EngineSource {
  /** `<repository>@sha256:<64 hex>`: an image by its digest, never by a tag. */
  image: string | null;
  /** `https://wheels.vllm.ai/<40 hex>/`: the engine's own wheels of one commit. */
  wheels: string | null;
}

/** Only a line from the outer signed list can appear as a next step. */
export interface KitEngine extends EngineSource {
  signed: boolean;
}

/** A repository of lowercase words split by slashes, each starting with a letter or a digit, then the digest: never a tag, a port or a scheme. */
const IMAGE = /^[a-z0-9][a-z0-9._-]{0,62}(?:\/[a-z0-9][a-z0-9._-]{0,62}){0,3}@sha256:[0-9a-f]{64}$/;
const WHEELS = /^https:\/\/wheels\.vllm\.ai\/[0-9a-f]{40}\/$/;

export const isEngineImage = (v: unknown): v is string => typeof v === "string" && IMAGE.test(v);
export const isEngineWheels = (v: unknown): v is string => typeof v === "string" && WHEELS.test(v);

/** Compare the whole repository name. A signature alone does not select an installation source. */
export const ANSWERED_REPOS: readonly string[] = ["vllm/vllm-openai", "lmsysorg/sglang"];
export const installableImage = (v: unknown): v is string =>
  isEngineImage(v) && ANSWERED_REPOS.includes(v.slice(0, v.indexOf("@")));

const NONE: EngineSource = { image: null, wheels: null };
const fields = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Check presence before filtering so a withheld image cannot be replaced from a second source. */
export const saysEngine = (v: unknown): boolean => "engine_image" in fields(v) || "engine_wheels" in fields(v);

// An older signed inventory can still describe an image that cannot be suggested.
// Keep a present source even if both installation values are withheld.
export function signedEngine(v: unknown): EngineSource | null {
  const o = fields(v);
  if (!saysEngine(o)) return null;
  const image = installableImage(o.engine_image) ? o.engine_image : null;
  return { image, wheels: isEngineWheels(o.engine_wheels) ? o.engine_wheels : null };
}

/** The outer signed list alone says it. */
export function kitEngine(list: Manifest): KitEngine {
  const signed = signedEngine(list);
  return signed === null ? { ...NONE, signed: false } : { ...signed, signed: true };
}

/**
 * The exact lines that get the engine a kit was made for, the image first: one for each place the kit names, null when it
 * names none. The wheels are vLLM's, so that line is for a kit made on vLLM alone. Every word comes from a shape the CLI
 * checked, with no space in it, so a line pastes as it is.
 */
export function engineInstall(order: Pick<Manifest["order"], "engine" | "engine_version">, e: EngineSource): string[] | null {
  const lines = [
    ...(installableImage(e.image) ? [`docker pull ${e.image}`] : []),
    ...(isEngineWheels(e.wheels) && order.engine === "vllm" ? [`pip install "vllm==${order.engine_version}" --extra-index-url ${e.wheels}`] : []),
  ];
  return lines.length > 0 ? lines : null;
}

/** The lines a step gives and whether the outer signed list names them. */
export interface EngineLines {
  engine_install: string[];
  engine_install_signed: boolean;
}

/**
 * Those lines as next steps, only when the outer signed list names them. `next` holds what an agent may run as it is. No rightnow
 * command and no MCP tool, so an agent shows them and the person says yes first.
 */
export const installSteps = (e: Partial<EngineLines> | null | undefined): Next[] =>
  (e?.engine_install_signed === true ? e.engine_install ?? [] : []).map((l) => ({ argv: l.replace(/"/g, "").split(" "), tool: null, arguments: {} }));
