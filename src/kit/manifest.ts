import { measuredCopy, type MeasuredCopy } from "../converted-copy.ts";
import { uniqueNames } from "./contract.ts";
import { CliError, writeLast } from "../core/errors.ts";
import { isEngineImage, isEngineWheels } from "./engine.ts";

/**
 * rightnow-kit-manifest.v1 (contracts/rightnow-kit-manifest.v1.schema.json), checked field by field after the signature.
 * It lists the kit's files; what each program of the kit is and how it runs comes from the kit's own `manifest.json`
 * (uk-kit-manifest.v1, kit/uk.ts), which is one of those signed files.
 */

export interface KitFile {
  path: string;
  sha256: string;
  bytes: number;
  executable: boolean;
}

/**
 * The signed list of a step kit (kit/step.ts). Same key, same archive, same rules for its files: only its order speaks of a
 * chip and a runtime by their shape, where the first version names two makers and two engines.
 */
export const LIST_V2 = "rightnow-kit-manifest.v2";

export interface Manifest {
  converted_copy?: MeasuredCopy;
  schema: "rightnow-kit-manifest.v1";
  run_id: string;
  kit_id: string;
  created_utc: string;
  /** The purchase this kit was sold under: passive, signed with the rest, never checked or sent anywhere. */
  purchase_id?: string;
  /** Where the engine build the kit fits comes from (kit/engine.ts): an image by its digest, and the engine's own wheels. */
  engine_image?: string;
  engine_wheels?: string;
  order: { gpu_vendor: "nvidia" | "amd"; gpu_name: string; gpu_count: number; engine: "vllm" | "sglang"; engine_version: string };
  archive: { format: "tar"; sha256: string; bytes: number };
  files: KitFile[];
}

/** A step kit's signed list. Its chip and runtime are read into the members that a pull and a check show for any kit; gpu_target is what its compiled files are made for. */
export interface StepList extends Omit<Manifest, "schema" | "order" | "engine_wheels"> {
  schema: typeof LIST_V2;
  order: { gpu_vendor: string; gpu_name: string; gpu_count: number; gpu_target: string; engine: string; engine_version: string };
}
export type AnyManifest = Manifest | StepList;
/** The list's name alone decides which kind a kit is. */
export const isStepList = (m: AnyManifest): m is StepList => m.schema === LIST_V2;

export const RELPATH = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._/-]{1,240}$/;
export const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/;

/** After a kit's signed list or manifest.json this CLI cannot run: nothing of it was used, and a current CLI may read it. */
export const MANIFEST_STEP = "Nothing of the kit was used. Update rightnow with its installer, then pull again.";
const SHA = /^[0-9a-f]{64}$/;
const TB = 1_099_511_627_776;

function bad(field: string): CliError {
  return new CliError("kit_manifest_invalid", `The kit's signed list is not valid (${field}).`, "refused", writeLast(MANIFEST_STEP));
}

/**
 * A signed kit with a member or a word that this CLI has never heard of, or in a later version of its form. Its signature
 * holds by now, so most likely nothing is wrong with it and a later RightNow made it. It is refused all the same, and never
 * reported as invalid.
 */
export const WORD_FORM = /^[a-z][a-z0-9_]{0,63}$/;
export const newer = (what: string): CliError => new CliError("kit_manifest_invalid", `This kit says something that this version of rightnow does not know yet (${what}).`, "refused", writeLast(MANIFEST_STEP), { data: { newer: true } });
/** Whether `v` is the same form's name as `known` ("a-form.v2") with a higher number behind it. */
export const laterForm = (v: unknown, known: string): boolean => {
  const at = known.lastIndexOf(".v") + 2, number = typeof v === "string" && v.startsWith(known.slice(0, at)) ? v.slice(at) : "";
  return /^[1-9]\d{0,3}$/.test(number) && Number(number) > Number(known.slice(at));
};

function obj(v: unknown, field: string, keys: readonly string[], required: readonly string[]): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw bad(field);
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad(field);
  for (const k of required) if (!(k in o)) throw bad(`${field}.${k}`);
  return o;
}

const int = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const match = (v: unknown, re: RegExp) => typeof v === "string" && re.test(v);

/** A name Windows keeps for a device, alone or before a dot (nul, aux.py, COM1.txt): no file of that name can be made there. */
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

/**
 * Can a pull write this listed path back on every machine a kit is pulled on, as the one file it names? Never with an
 * empty part (a//b) or a final slash (notes/), a part that ends in a dot (Windows drops it), a device name, or a first
 * part that starts with .rightnow- in any case (the names of the CLI's own files in the kit folder).
 */
function writable(path: string): boolean {
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p.endsWith(".") || DEVICE.test(p))) return false;
  return !parts[0]!.toLowerCase().startsWith(".rightnow-");
}

/** The first version's order: two makers and two engines, as every kit sold so far names them. */
function firstOrder(v: unknown): void {
  const o = obj(v, "order", ["gpu_vendor", "gpu_name", "gpu_count", "engine", "engine_version"], ["gpu_vendor", "gpu_name", "gpu_count", "engine", "engine_version"]);
  if (o.gpu_vendor !== "nvidia" && o.gpu_vendor !== "amd") throw bad("order.gpu_vendor");
  if (!match(o.gpu_name, /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,63}$/)) throw bad("order.gpu_name");
  if (!int(o.gpu_count, 1, 64)) throw bad("order.gpu_count");
  if (o.engine !== "vllm" && o.engine !== "sglang") throw bad("order.engine");
  if (!match(o.engine_version, /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/)) throw bad("order.engine_version");
}

/** The second version's: a chip and a runtime by their shape. No maker, chip or runtime is named here. */
function secondOrder(v: unknown): StepList["order"] & { image: string | null } {
  const o = obj(v, "order", ["chip", "runtime"], ["chip", "runtime"]);
  const c = obj(o.chip, "order.chip", ["maker", "name", "target", "count"], ["maker", "name", "target", "count"]), r = obj(o.runtime, "order.runtime", ["name", "version", "image"], ["name", "version", "image"]);
  if (!match(c.maker, /^[a-z][a-z0-9_.-]{0,31}$/)) throw bad("order.chip.maker");
  if (!match(c.name, /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,63}$/)) throw bad("order.chip.name");
  if (!match(c.target, /^[a-z0-9][a-z0-9_.+-]{0,31}$/)) throw bad("order.chip.target");
  if (!int(c.count, 1, 64)) throw bad("order.chip.count");
  if (!match(r.name, /^[a-z][a-z0-9_.-]{0,31}$/)) throw bad("order.runtime.name");
  if (!match(r.version, /^[0-9][0-9A-Za-z.+_-]{0,39}$/)) throw bad("order.runtime.version");
  // By its digest or not at all: a tag can point somewhere else tomorrow.
  if (r.image !== null && !isEngineImage(r.image)) throw bad("order.runtime.image");
  return { gpu_vendor: c.maker as string, gpu_name: c.name as string, gpu_count: c.count as number, gpu_target: c.target as string, engine: r.name as string, engine_version: r.version as string, image: r.image as string | null };
}

/** The signed list of a kit of the kinds sold so far. A step kit's list is refused here, as any list of another version. */
export function checkManifest(v: unknown): Manifest {
  const m = checkList(v);
  if (isStepList(m)) throw bad("schema");
  return m;
}

/** A signed list as its text. One of the second version names each member once: two readers could each take another of two. */
export function readList(text: string): AnyManifest {
  const m = checkList(JSON.parse(text));
  if (isStepList(m) && !uniqueNames(text)) throw bad("a member twice");
  return m;
}

/** A signed list of either kind. Whoever reads one has held its signature before, so a later form of it is RightNow's own. */
export function checkList(v: unknown): AnyManifest {
  if (laterForm((v as { schema?: unknown } | null)?.schema, LIST_V2)) throw newer("schema");
  const raw = obj(v, "manifest", ["schema", "run_id", "kit_id", "created_utc", "converted_copy", "purchase_id", "engine_image", "engine_wheels", "order", "archive", "files"], ["schema", "run_id", "kit_id", "created_utc", "order", "archive", "files"]);
  const { converted_copy, ...m } = raw;
  const copy = measuredCopy(converted_copy);
  if (copy) m.converted_copy = copy;
  const second = m.schema === LIST_V2;
  if (!second && m.schema !== "rightnow-kit-manifest.v1") throw bad("schema");
  if (!match(m.run_id, ID)) throw bad("run_id");
  if (!match(m.kit_id, ID)) throw bad("kit_id");
  if (m.purchase_id !== undefined && !match(m.purchase_id, ID)) throw bad("purchase_id");
  // Optional, each in its one exact shape: any other value refuses the list, so no line ever prints one.
  if (m.engine_image !== undefined && !isEngineImage(m.engine_image)) throw bad("engine_image");
  if (m.engine_wheels !== undefined && !isEngineWheels(m.engine_wheels)) throw bad("engine_wheels");
  if (!match(m.created_utc, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/)) throw bad("created_utc");
  // Where a step kit's runtime comes from stands in its order alone, so these two have no place in its list.
  if (second && (m.engine_image !== undefined || m.engine_wheels !== undefined)) throw bad("engine_image");
  const order = second ? secondOrder(m.order) : null;
  if (!second) firstOrder(m.order);
  const a = obj(m.archive, "archive", ["format", "sha256", "bytes"], ["format", "sha256", "bytes"]);
  if (a.format !== "tar" || !match(a.sha256, SHA) || !int(a.bytes, 1, TB)) throw bad("archive");
  if (!Array.isArray(m.files) || m.files.length < 1 || m.files.length > 100_000) throw bad("files");
  const seen = new Set<string>();
  for (const f of m.files) {
    const x = obj(f, "files[]", ["path", "sha256", "bytes", "executable"], ["path", "sha256", "bytes", "executable"]);
    if (!match(x.path, RELPATH) || !writable(x.path as string)) throw bad("files[].path");
    // Two names that differ only in case would land on one file on macOS and Windows.
    const key = (x.path as string).toLowerCase();
    if (seen.has(key)) throw bad("files[].path twice");
    seen.add(key);
    if (!match(x.sha256, SHA) || !int(x.bytes, 0, TB) || typeof x.executable !== "boolean") throw bad("files[]");
  }
  // A file whose name is also a folder of another file (ops and ops/x, case aside): the two cannot both be written.
  for (const key of seen) {
    for (let i = key.indexOf("/"); i !== -1; i = key.indexOf("/", i + 1)) if (seen.has(key.slice(0, i))) throw bad("files[].path is a file and a folder");
  }
  if (order === null) return m as unknown as Manifest;
  const { image, ...rest } = order;
  return { ...(m as unknown as StepList), order: rest, ...(image !== null && { engine_image: image }) };
}
