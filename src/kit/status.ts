import { realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import type { Command } from "../commands.ts";
import { bool, only } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { pathArg, positional } from "../core/files.ts";
import { rows } from "../core/style.ts";
import { readVerifySnapshot } from "../verify/report.ts";
import { kitHistory } from "./history.ts";
import { homeKit, readHome, type ModelRef } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { hasVerifyOut, kitOpensOnce, liveDetached, openKit, partialVerifyCache, PRINT_V, readVerifyModel, snapshotRevision, verifyClaimed, verifyOrigin, type LocalKit } from "./local.ts";
import { homeModelStatus, loadList, modelMatches, uncertainFolder } from "./run.ts";
import { shownSelection } from "./uk.ts";

type Saved = { verdict: "verified"; started_utc: string; measured_loads?: number[] } | { verdict: "unknown" } | null;
const sharedPath = (path: string) => process.platform === "win32" && /^[\\/]{2}/.test(path);

// Historical only. A recorded folder is usable only for the same signed copy
// and home selection. Never adopt an old report, start a probe or send it.
function savedCheck(kit: LocalKit, ref?: ModelRef): Saved {
  const unknown = { verdict: "unknown" } as const;
  try {
    const id = kit.manifest.kit_id;
    if (verifyClaimed(id) || liveDetached(id)) return unknown;
    if (!hasVerifyOut(kit)) return partialVerifyCache(kit) ? unknown : null;
    const kept = readVerifyModel(kit);
    const order = kit.manifest.order;
    if (!ref || !kept || kit.uk.needsNewReader || kept.kit_origin !== verifyOrigin(kit) || kept.print_v !== PRINT_V ||
        !kept.hardware || !kept.gpus || kept.hardware.vendor !== order.gpu_vendor ||
        (kit.uk.optimized && kept.engine !== order.engine + " " + order.engine_version) ||
        !isAbsolute(kept.folder) || sharedPath(kept.folder) || kept.print !== ref.print || kept.revision !== snapshotRevision(kept.folder) ||
        modelMatches(kit.uk.model, kept.folder) === "false" || uncertainFolder(kit, kept.folder, kept)) return unknown;
    const saved = readVerifySnapshot(kit);
    const { started_utc, verdict } = saved.measured;
    // The report records whole seconds. Copying an older pass can give it a newer file time.
    if (!saved.matches || verdict !== "verified" || !started_utc ||
        kept.started_ms <= 0 || Date.parse(started_utc) < Math.floor(kept.started_ms / 1000) * 1000 ||
        homeModelStatus(kit, kept.folder, ref) !== "same" || !saved.unchanged() ||
        JSON.stringify(readVerifyModel(kit)) !== JSON.stringify(kept)) return unknown;
    // Old reports can name timing rows without a scheduled answer check.
    // Keep those historical readings separate from any output claim.
    const loads = saved.measured.loads.filter(l => l.confirmed !== false && l.stock?.tok_s_per_user != null &&
      (!kit.uk.optimized || l.ours?.tok_s_per_user != null)).map(l => l.in_flight);
    return { verdict, started_utc, ...(loads.length && { measured_loads: loads }) };
  } catch {
    return unknown;
  }
}

function slot(kit: LocalKit, ref?: ModelRef) {
  // A private kit names no revision: its selection, and only there (a public kit's slot keeps its keys).
  const own = kit.uk.private_model;
  return { kit_id: kit.manifest.kit_id, model_revision: kit.uk.model?.revision ?? null, ...(own ? { model: shownSelection(own) } : {}), saved_check: savedCheck(kit, ref) };
}

/** The model row: a private kit's selection, else the revision the kit pins. */
function modelRow(value: { model_revision: string | null; model?: ReturnType<typeof shownSelection> }): [string, string] {
  return value.model ? ["Model", `your own files, selection ${value.model.alias} (${value.model.files_sha256_prefix})`] : ["Revision", value.model_revision ?? "unknown"];
}

function describe(name: string, value: ReturnType<typeof slot> | null, created?: string | null) {
  if (!value) return rows([[name, "none"]]);
  const saved = value.saved_check;
  return rows([[name, value.kit_id], ["Created", created === undefined ? null : created ?? "unknown"], modelRow(value),
    ["Saved check", !saved ? "none found" : saved.verdict === "verified" ? "verified, started " + saved.started_utc : "unconfirmed"],
    ["Saved timings", saved?.verdict === "verified" ? loadList(saved.measured_loads ?? []) ?? "load unknown" : null]]);
}

function describeHistory(history: Awaited<ReturnType<typeof kitHistory>>, current: ReturnType<typeof slot>, previous: ReturnType<typeof slot> | null) {
  const lines = ["Selection saved " + (history.selection_saved_utc ?? "at an unknown time"),
    "Local copies by creation time. Each listed kit matched its signed files."];
  for (const entry of history.entries) {
    lines.push("");
    if (entry.selection === "current") lines.push(...describe("Current", current, entry.created_utc));
    else if (entry.selection === "previous") lines.push(...describe("Previous", previous, entry.created_utc));
    else lines.push(...rows([["Other copy", entry.kit_id], ["Created", entry.created_utc ?? "unknown"],
      modelRow(entry), ["Saved check", "not read for other copies"]]));
  }
  if (history.partial) lines.push("Partial list. Some folders could not be confirmed or the scan reached its limit.");
  lines.push("Creation times do not show when a kit ran.");
  return lines;
}

export function kitStatusCommand(keys = KIT_KEYS): Command {
  return {
    words: ["kit", "status"],
    summary: "Read the selected and previous kits in a local kit home. Ask before reading the home and its recorded model metadata. A null saved_check means no report was found. An unknown verdict means the check could not be confirmed. A verified verdict describes a saved check only. No service or hardware probe, sign-in, download or switch.",
    params: [
      { name: "dir", type: "string", required: true, positional: true, description: "The kit home that holds the signed kit folders." },
      { name: "history", type: "boolean", description: "With permission, list other signed copies of this run by creation time. Check history.partial for skipped folders or scan limits. Other copies have no confirmed selection history." },
    ],
    booleans: ["history"],
    // The CLI makes no requests. A user-supplied folder can be a mounted share.
    readOnly: true,
    async run(p) {
      only(p, ["history"]);
      const withHistory = bool(p, "history");
      const dir = positional(p, 2, "kit home");
      if (!dir.trim()) throw usage("Name the kit home.");
      const root = resolve(pathArg(dir));
      if (sharedPath(root)) throw usage("Use a local kit home.");
      try {
        const home = readHome(root);
        if (!home) throw new CliError("kit_not_found", "No kit home found.", "not_found");
        const canonical = realpathSync(root);
        const invalid = () => new CliError("kit_home_invalid", "The kit selection changed or does not match the signed kits.", "refused");
        if (home.current === home.previous || sharedPath(canonical)) throw invalid();
        const open = async (name: string) => {
          const kit = await openKit(homeKit(canonical, name), keys);
          if (kit.dir !== join(canonical, name) || kit.manifest.run_id !== home.run_id || name !== "kit-" + kit.manifest.kit_id) throw invalid();
          return kit;
        };
        const { selected, prior, history } = await kitOpensOnce(async () => {
          const selected = await open(home.current);
          const prior = home.previous ? await open(home.previous) : null;
          const history = withHistory ? await kitHistory(canonical, home, selected, prior, keys) : null;
          if (history) {
            // Inspecting other versions takes time. Recheck the selected files
            // before using their saved reports. Unchanged bytes stay cached.
            if (prior && home.previous && (await open(home.previous)).manifest_sha256 !== prior.manifest_sha256) throw invalid();
            if ((await open(home.current)).manifest_sha256 !== selected.manifest_sha256) throw invalid();
          }
          return { selected, prior, history };
        });
        const current = slot(selected, home.current_model_ref);
        const previous = prior ? slot(prior, home.previous_model_ref) : null;
        if (realpathSync(root) !== canonical || JSON.stringify(readHome(root)) !== JSON.stringify(home)) throw invalid();
        return {
          command: "kit status", data: { run_id: home.run_id, current, previous, service_checked: false, fresh_verification: false, ...(history && { history }) },
          text: ["Local kit selection for run " + home.run_id,
            ...(history ? describeHistory(history, current, previous) : [...describe("Current", current), "", ...describe("Previous", previous)]),
            "No new verification ran. Running services and hardware were not checked."].join("\n"),
        };
      } catch (error) {
        // Existing repair hints can include absolute paths or download commands.
        const e = error instanceof CliError ? error : undefined;
        const message = e?.code === "kit_not_found" ? "The kit home or a selected kit is missing."
          : e?.code === "kit_changed" ? "A selected kit no longer matches its signed files."
          : "Could not confirm the local kit selection.";
        throw new CliError(e?.code ?? "kit_home_invalid", message, e?.exit ?? "refused",
          "Check the kit home and its signed kit folders. Nothing was changed or sent.");
      }
    },
  };
}
