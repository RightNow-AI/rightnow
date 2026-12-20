import { lstatSync, opendirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { utcTime } from "../api/client.ts";
import { homeKit, type Home } from "./home.ts";
import { openKit, peekKit, type LocalKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./pull.ts";
import { shownSelection, UK_MANIFEST } from "./uk.ts";

// The home records only two selections. A third folder may be an interrupted
// update or a kit that was never used. Never follow a link, a nested home or
// an old report to discover another copy. Bound the additional reads even
// when a user names a large directory.
const MAX_ENTRIES = 512;
const MAX_OTHERS = 16;
const MAX_FILES = 10_000;
const MAX_BYTES = 256 * 1024 * 1024;

type Selection = "current" | "previous" | "other";
function version(kit: LocalKit, selection: Selection) {
  const own = kit.uk.private_model;
  return {
    selection, kit_id: kit.manifest.kit_id, created_utc: utcTime(kit.manifest.created_utc),
    model_revision: kit.uk.model?.revision ?? null,
    // A private kit names no revision: its selection, and only there (the digest's first 12 hex digits).
    ...(own ? { model: shownSelection(own) } : {}),
  };
}

function smallFile(dir: string, name: string, limit: number) {
  const info = lstatSync(join(dir, name));
  return info.isFile() && !info.isSymbolicLink() && info.size <= limit;
}

/** Local inventory by signed build time. Neither a deployment log nor a list of rollback targets. */
export async function kitHistory(root: string, home: Home, selected: LocalKit, prior: LocalKit | null, keys: Readonly<Record<string, string>>) {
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
        const peek = await peekKit(dir, keys);
        if (peek.dir !== dir || peek.manifest.run_id !== home.run_id || name !== "kit-" + peek.manifest.kit_id) {
          partial = true;
          continue;
        }
        const size = peek.manifest.files.reduce((sum, f) => sum + f.bytes, 0);
        if (size > MAX_BYTES - bytes || peek.manifest.files.length > MAX_FILES - files) { partial = true; continue; }
        bytes += size;
        files += peek.manifest.files.length;
        const kit = await openKit(dir, keys);
        if (kit.dir !== dir || peek.manifest_sha256 !== kit.manifest_sha256) { partial = true; continue; }
        entries.push(version(kit, "other"));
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
