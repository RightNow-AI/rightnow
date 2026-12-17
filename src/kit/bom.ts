import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LocalKit } from "./local.ts";
import { UK_MANIFEST } from "./uk.ts";

const BOM_FILE = "kit-bom.cdx.json";

/**
 * What kit check says of a kit's bill of materials. It is a document: every file it names was already checked against
 * the signed list before it is read, so it never stops check, deploy or serve. `listed`: it reads and matches the signed
 * kit. `unreadable`: it is listed but does not read or does not match (said on its row, to tell RightNow). `none`: the
 * kit lists no bill (every kit sold before it).
 */
export type KitBom =
  | { state: "listed"; path: string; files: number; engine_image: string | null; model: LocalKit["uk"]["model"] }
  | { state: "unreadable"; path: string }
  | { state: "none" };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** All files belong in the one list checked against the signed paths. */
function isComponent(v: unknown): v is Record<string, unknown> & { name: string } {
  return isObject(v) && typeof v.name === "string" && !("components" in v);
}

/** Only after openKit has checked the signed list and every file, including the bill itself. */
export function readBom(kit: LocalKit): KitBom {
  const { manifest } = kit;
  if (!manifest.files.some((f) => f.path === BOM_FILE)) return { state: "none" };
  const path = join(kit.dir, BOM_FILE);
  const read = matchBom(kit, path);
  return read ?? { state: "unreadable", path };
}

/** The bill against the signed kit: what it lists, or null when it does not read or does not match. */
function matchBom(kit: LocalKit, path: string): Extract<KitBom, { state: "listed" }> | null {
  const { manifest, uk } = kit;
  let bill: unknown;
  try {
    bill = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
  if (!isObject(bill) || bill.bomFormat !== "CycloneDX" || bill.specVersion !== "1.6" || bill.version !== 1) return null;
  if ("serialNumber" in bill || !isObject(bill.metadata) || "timestamp" in bill.metadata || !Array.isArray(bill.components)) return null;
  const app = bill.metadata.component;
  if (!isComponent(app) || app.type !== "application" || app.name !== `kit-${manifest.kit_id}` || app.version !== manifest.kit_id) return null;

  // Consume each signed entry once, regardless of the order in the bill.
  const remaining = new Map<string, string>();
  for (const f of manifest.files) {
    if (f.path !== BOM_FILE && f.path !== UK_MANIFEST) remaining.set(f.path, f.sha256);
  }
  const files = remaining.size;
  let image = manifest.engine_image;
  let model = uk.model;
  // What the bill itself names: the image and the model are reported only when it lists them.
  let listedImage: string | null = null;
  let listedModel: LocalKit["uk"]["model"] = null;
  for (const c of bill.components) {
    if (!isComponent(c)) return null;
    switch (c.type) {
      case "file": {
        const expected = remaining.get(c.name);
        if (!expected || !Array.isArray(c.hashes) || c.hashes.length !== 1) return null;
        const hash = c.hashes[0];
        if (!isObject(hash) || hash.alg !== "SHA-256" || hash.content !== expected) return null;
        remaining.delete(c.name);
        break;
      }
      // The engine image and the model are each optional (the writer names the image only when its registry binds it
      // to one digest), at most once, and, when named, exactly what the signed list and the kit's manifest.json say.
      case "container":
        if (!image || typeof c.version !== "string" || `${c.name}@${c.version}` !== image) return null;
        listedImage = image;
        image = undefined;
        break;
      case "machine-learning-model":
        if (!model || c.name !== model.repo || c.version !== (model.revision ?? undefined)) return null;
        listedModel = model;
        model = null;
        break;
      // A type this CLI does not know (a later writer's licence or library entry) is skipped, never a reason to stop: an
      // older CLI keeps reading newer kits.
      default:
        break;
    }
  }
  // Every payload file, exactly once. The image and the model may be left out.
  if (remaining.size) return null;
  return { state: "listed", path, files, engine_image: listedImage, model: listedModel };
}
