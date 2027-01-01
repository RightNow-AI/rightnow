import { lstatSync, opendirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { utcTime } from "../api/client.ts";
import { homeKit, type Home } from "./home.ts";
import { openAnyKit, peekAnyKit, type LocalKit, type StepKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./pull.ts";
import { ownModel } from "./step-model.ts";
import { programOf } from "../own/road.ts";
import { shownSelection, UK_MANIFEST } from "./uk.ts";

// The home records only two selections. A third folder may be an interrupted
// update or a kit that was never used. Never follow a link, a nested home or
// an old report to discover another copy. Bound the additional reads even
// when a user names a large directory.
const MAX_ENTRIES = 512;
const MAX_OTHERS = 16;
const MAX_FILES = 10_000;
const MAX_BYTES = 256 * 1024 * 1024;

/** A kit of either kind, as openAnyKit gives it. */
export type Opened = { kit: LocalKit; step?: undefined } | { step: StepKit; kit?: undefined };
export type ShownModel = ReturnType<typeof shownSelection> | { repo: string; revision: string | null; own?: true } | { theirs: string; says: string };
/** What a kit says of its model: the revision that it pins, and the model where that alone does not name it. */
export function modelOfKit(o: Opened): { model_revision: string | null; model?: ShownModel } {
  if (o.step) {
    const m = o.step.step.model, own = ownModel(m), program = programOf(o.step);
    if (program) return { model_revision: null, model: program.modelData(m.theirs!) };
    return { model_revision: own ? null : m.revision, model: own ? { repo: m.repo, revision: null, own } : { repo: m.repo, revision: m.revision } };
  }
  const own = o.kit.uk.private_model;
  // A private kit names no revision: its selection, and only there (the digest's first 12 hex digits).
  return { model_revision: o.kit.uk.model?.revision ?? null, ...(own ? { model: shownSelection(own) } : {}) };
}

type Selection = "current" | "previous" | "other";
function version(o: Opened, selection: Selection) {
  const { manifest } = o.step ?? o.kit;
  return { selection, kit_id: manifest.kit_id, ...(o.step ? { kit_kind: "step" as const } : {}), created_utc: utcTime(manifest.created_utc), ...modelOfKit(o) };
}

function smallFile(dir: string, name: string, limit: number) {
  const info = lstatSync(join(dir, name));
  return info.isFile() && !info.isSymbolicLink() && info.size <= limit;
}

/** Local inventory by signed build time. Neither a deployment log nor a list of rollback targets. */
export async function kitHistory(root: string, home: Home, selected: Opened, prior: Opened | null, keys: Readonly<Record<string, string>>) {
  const entries = [version(selected, "current")];
  if (prior) entries.push(version(prior, "previous"));
  let partial = false, others = 0, files = 0, bytes = 0;
  const folder = opendirSync(root);
  try {
    for (let seen = 0; ; seen++) {
      const child = folder.readSync();
      if (!child) break;
      if (seen >= MAX_ENTRIES) { partial = true; break; }
      const name = child.name;
      if (name === home.current || name === home.previous || !name.startsWith("kit-") || !ID.test(name.slice(4))) continue;
      if (++others > MAX_OTHERS) { partial = true; break; }
      try {
        const dir = homeKit(root, name);
        if (realpathSync(dir) !== dir || !smallFile(dir, MANIFEST_FILE, 2 * 1024 * 1024) ||
            !smallFile(dir, SIGNATURE_FILE, 16 * 1024) || !smallFile(dir, UK_MANIFEST, 2 * 1024 * 1024)) {
          partial = true;
          continue;
        }
        // Check the signed identity and cost before hashing the other files.
        const peek = await peekAnyKit(dir, keys);
        if (peek.dir !== dir || peek.manifest.run_id !== home.run_id || name !== "kit-" + peek.manifest.kit_id) {
          partial = true;
          continue;
        }
        const size = peek.manifest.files.reduce((sum, f) => sum + f.bytes, 0);
        if (size > MAX_BYTES - bytes || peek.manifest.files.length > MAX_FILES - files) { partial = true; continue; }
        bytes += size;
        files += peek.manifest.files.length;
        const found = await openAnyKit(dir, keys), kit = found.step ?? found.kit;
        if (kit.dir !== dir || peek.manifest_sha256 !== kit.manifest_sha256) { partial = true; continue; }
        entries.push(version(found, "other"));
      } catch {
        // The folder name and even a repair hint can contain private data.
        partial = true;
      }
    }
  } finally {
    folder.closeSync();
  }
  entries.sort((a, b) => {
    const left = a.created_utc ?? "", right = b.created_utc ?? "";
    if (left !== right) return left < right ? 1 : -1;
    return a.kit_id < b.kit_id ? -1 : a.kit_id === b.kit_id ? 0 : 1;
  });
  return { selection_saved_utc: utcTime(home.switched_utc), partial, entries };
}
