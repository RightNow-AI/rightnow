import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { clean } from "../auth/session.ts";
import { modelList } from "../kit/weights.ts";
import { libraryOf } from "./doctor.ts";
import { hfLocal, type hfRoots } from "./hf.ts";

interface Entry { name: string; real: string; bytes: number; identity: string }
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const inside = (p: string) => p.length <= 1024 && !/[\\:\x00-\x1f\x7f]/.test(p) && p.split("/").every(s => s && s !== "." && s !== "..");

/** Only metadata is opened. Names in the list are compared with directory entries, never used to open files. */
export function readModel(id: string, roots: ReturnType<typeof hfRoots>, revision?: string) {
  const location: { snapshot: string | null } = { snapshot: null };
  let partial = false;
  const files: Entry[] = [];
  const weights = { ...hfLocal(id, {}, {
    roots, snapshot(at) {
      try { location.snapshot = realpathSync(at); } catch { partial = true; }
    }, partial() { partial = true; },
    file(name, real, bytes, identity) { files.push({ name, real, bytes, identity }); },
  }, revision) };
  const { snapshot } = location;
  const expected = new Map<string, number | null>(), actual = new Map(files.map(f => [f.name, f]));
  let library: string | null = null, lower = 0, indexed = false;
  for (const f of files) {
    const config = f.name === "config.json";
    if (!config && !/(?:\.index\.json|^(?:weights|manifest|model_index)\.json)$/.test(f.name)) continue;
    if (f.bytes > (config ? 4 : 64) * 1024 ** 2) { partial = true; continue; }
    // A cache link may point to a blob. A metadata name is never permission to open another local file.
    if (!snapshot || (f.real !== join(snapshot, f.name) && dirname(f.real) !== join(dirname(dirname(snapshot)), "blobs"))) {
      partial = true;
      continue;
    }
    let data: unknown;
    try { data = JSON.parse(readFileSync(f.real, "utf8")); } catch { partial = true; continue; }
    if (!object(data)) { partial = true; continue; }
    if (config) { library = libraryOf(data); continue; }
    const folder = posix.dirname(f.name);
    const want = (name: string, size: number | null) => {
      if (!inside(name)) { partial = true; return; }
      const key = posix.join(folder, name);
      if (size !== null && expected.get(key) != null && expected.get(key) !== size) partial = true;
      expected.set(key, size ?? expected.get(key) ?? null);
    };
    const list = modelList(data);
    if (Array.isArray(data.files) || object(data.files)) {
      if (Object.keys(data.files).length !== (list?.length ?? 0)) partial = true;
    }
    if (list && /(?:^|\/)weights\.json$/.test(f.name)) indexed = true;
    for (const item of list ?? []) want(item.path, item.bytes);
    if ("weight_map" in data && !object(data.weight_map)) partial = true;
    if (!object(data.weight_map)) continue;
    const names = new Set(Object.values(data.weight_map));
    if (!names.size) partial = true;
    let present = 0, missing = false;
    for (const value of names) {
      if (typeof value !== "string" || !inside(value)) { partial = true; continue; }
      indexed = true;
      want(value, null);
      const file = actual.get(posix.join(folder, value));
      if (file) present += file.bytes;
      else missing = true;
    }
    // The tensor total excludes headers. It is a lower bound, never an exact download size.
    const total = object(data.metadata) ? data.metadata.total_size : null;
    if (missing && typeof total === "number" && Number.isSafeInteger(total)) lower = Math.max(lower, total - present);
  }
  const missing: string[] = [];
  let bytes = 0, exact = true;
  for (const [name, want] of expected) {
    const found = actual.get(name);
    if (found && (want === null || want === found.bytes)) continue;
    missing.push(name);
    if (want === null || (found && found.bytes > want)) exact = false;
    else bytes += Math.max(0, want - (found?.bytes ?? 0));
  }
  weights.missing_shards = missing.length;
  if (!Number.isSafeInteger(bytes) || !Number.isSafeInteger(weights.bytes)) partial = true;
  const listed = expected.size && !partial ? expected.size : null;
  const missing_bytes = listed !== null && exact && Number.isSafeInteger(bytes) ? bytes : null;
  return {
    weights, snapshot, files, indexed, hub: roots.find(r => r.from === weights.from)?.path,
    library,
    facts: { found: weights.found, files: partial ? null : files.length, bytes: partial ? null : weights.bytes, listed,
      missing: listed === null ? null : missing.length, missing_bytes, missing_at_least_bytes: partial ? null : Math.max(bytes, lower) || missing_bytes,
      partial, stays_here: { missing: missing.slice(0, 32).map(name => clean(name, 1024)) } },
  };
}
export type ModelRead = ReturnType<typeof readModel> & { windows?: number | null };
