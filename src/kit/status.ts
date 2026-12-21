import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import type { Command } from "../commands.ts";
import { bool, num, only } from "../core/args.ts";
import { monoOf, realClock } from "../core/clock.ts";
import { CliError, usage } from "../core/errors.ts";
import { pathArg, positional } from "../core/files.ts";
import { rows } from "../core/style.ts";
import { readingFigure, readVerifySnapshot } from "../verify/report.ts";
import { observeDeploy, selectionOf, type DeployObservation, type DeployReader } from "./deploy-start.ts";
import { kitHistory } from "./history.ts";
import { homeKit, readHome, type ModelRef } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { detachedAlive, hasVerifyOut, kitOpensOnce, liveDetached, openKit, partialVerifyCache, peekKit, PRINT_V, processStart, readVerifyModel, selectedWorker, snapshotRevision, verifyClaimed, verifyOrigin, type LocalKit } from "./local.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { homeModelStatus, loadList, modelMatches, uncertainFolder } from "./run.ts";
import { shownSelection } from "./uk.ts";

type Saved = { verdict: "verified"; started_utc: string; measured_loads?: number[] } | { verdict: "unknown" } | null;
const sharedPath = (path: string) => process.platform === "win32" && /^[\\/]{2}/.test(path);

// Historical only. A recorded folder is usable only for the same signed copy
// and home selection. Never adopt an old report, start a probe or send it.
function savedCheck(kit: LocalKit, ref?: ModelRef, remember?: (pair: string) => void): Saved {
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
    const loads = saved.measured.loads.filter(l => l.confirmed !== false && readingFigure(l.stock) !== null &&
      (!kit.uk.optimized || readingFigure(l.ours) !== null)).map(l => l.in_flight);
    if (remember) remember(selectionOf(kit.dir, kept.folder));
    return { verdict, started_utc, ...(loads.length && { measured_loads: loads }) };
  } catch {
    return unknown;
  }
}

function slot(kit: LocalKit, ref?: ModelRef, remember?: (pair: string) => void) {
  // A private kit names no revision: its selection, and only there (a public kit's slot keeps its keys).
  const own = kit.uk.private_model;
  return { kit_id: kit.manifest.kit_id, model_revision: kit.uk.model?.revision ?? null, ...(own ? { model: shownSelection(own) } : {}), saved_check: savedCheck(kit, ref, remember) };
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

function describeProcess(observation: DeployObservation) {
  const line = observation.state === "unsupported" ? "Checking a deploy process requires Linux."
    : observation.state === "not_recorded" ? "No deploy record found in the home or either selected folder."
    : observation.state === "unconfirmed" ? "Could not confirm a single deploy process."
    : observation.folders ? `A local process matches the deploy record for the ${observation.folders} kit and model folders.`
    : "A local process matches the deploy record. Its kit and model folders are unconfirmed.";
  return [line, "This check does not identify what serves traffic. Confirm the service before any switch."];
}

// The worker can belong to a second copy of this kit. A launch record by
// itself cannot bind the process to this folder and its signed manifest.
function checkProgress(kit: LocalKit) {
  if (process.platform !== "linux") return { state: "unsupported" } as const;
  const unknown = { state: "unconfirmed" } as const;
  try {
    if (verifyClaimed(kit.manifest.kit_id)) return unknown;
    const worker = selectedWorker(kit), kept = readVerifyModel(kit);
    const now = Date.now();
    if (!worker?.start || worker.kit_dir !== kit.dir || !Number.isSafeInteger(worker.started_ms) || worker.started_ms <= 0 ||
        !kept || kept.kit_origin !== verifyOrigin(kit) || !Number.isSafeInteger(kept.started_ms) ||
        kept.started_ms < worker.started_ms || kept.started_ms > now || processStart(worker.pid) !== worker.start ||
        !detachedAlive(worker)) return unknown;
    if (JSON.stringify(selectedWorker(kit)) !== JSON.stringify(worker) ||
        JSON.stringify(readVerifyModel(kit)) !== JSON.stringify(kept) || verifyClaimed(kit.manifest.kit_id) ||
        processStart(worker.pid) !== worker.start || !detachedAlive(worker)) return unknown;
    return { state: "matched", elapsed_s: Math.floor((now - worker.started_ms) / 1000) } as const;
  } catch {
    return unknown;
  }
}

export function kitStatusCommand(keys = KIT_KEYS, reader?: DeployReader): Command {
  return {
    words: ["kit", "status"],
    summary: "Ask before reading current and previous kits and model metadata. saved_check is historical. Null means absent, unknown means unconfirmed. No service or hardware probe, sign-in, download or switch.",
    params: [
      { name: "dir", type: "string", required: true, positional: true, description: "The kit home. With progress, use the exact kit_dir from the download instead." },
      { name: "progress", type: "boolean", description: "Ask separately. Check the Linux verification process for this exact kit. Omit history and process. This cannot confirm results, sharing or permission to retry." },
      { name: "history", type: "boolean", description: "With permission, list signed copies by creation time. Check history.partial for omissions. Other copies lack confirmed selection history." },
      { name: "process", type: "boolean", description: "Ask separately to compare Linux deploy records and process identity with both saved checks. Cannot confirm service, traffic or loaded files." },
      { name: "poll-after", type: "number", numeric: { minimum: 1, maximum: 30 }, description: "Seconds to wait before one local status read. Use progress or process without history. Keep the same folder." },
    ],
    booleans: ["history", "process", "progress"],
    // The CLI makes no requests. A user-supplied folder can be a mounted share.
    readOnly: true,
    async run(p, io) {
      only(p, ["history", "process", "progress", "poll-after"]);
      const withHistory = bool(p, "history");
      const withProcess = bool(p, "process");
      const progress = bool(p, "progress");
      if (progress && (withHistory || withProcess)) throw usage("Use --progress without --history or --process on the exact kit folder.");
      const pause = num(p, "poll-after", 1, 30);
      if (pause !== undefined && (withHistory || (!progress && !withProcess))) {
        throw usage("Use --poll-after with --progress or --process, without --history.");
      }
      if (pause !== undefined && io.waitCapS !== undefined && pause + 1 > io.waitCapS) {
        throw usage("The pause leaves too little time for this read.", "Wait outside this call. Keep the same folder.");
      }
      const dir = positional(p, 2, progress ? "kit folder" : "kit home");
      if (!dir.trim()) throw usage(progress ? "Name the exact kit folder." : "Name the kit home.");
      const root = resolve(pathArg(dir));
      if (sharedPath(root)) throw usage(progress ? "Use a local kit folder." : "Use a local kit home.");
      const now = monoOf(realClock);
      const deadline = io.waitCapS === undefined ? Infinity : now() + io.waitCapS * 1000;
      const checkTime = (reserve = 0) => {
        if (pause === undefined) return;
        if (io.signal?.aborted || now() + reserve >= deadline) {
          throw new CliError("call_cancelled", "Stopped waiting for local kit status.", "stopped",
            "Only the status read stopped. No verification or service was stopped.");
        }
      };
      const wait = async (seconds: number) => {
        checkTime(seconds * 1000);
        if (!io.json && io.tty?.err) io.err(`Reading in ${seconds} s. Ctrl-C cancels this read.`);
        const due = now() + seconds * 1000;
        for (let left = due - now(); left > 0; left = due - now()) {
          await realClock.sleep(Math.ceil(left), io.signal);
          checkTime();
        }
      };
      try {
        checkTime();
        if (progress) {
          // The ordinary opener also accepts a home. Never follow a changing
          // home selection or fall back to an adjacent kit for this read.
          if (!existsSync(join(root, MANIFEST_FILE)) || realpathSync(root) !== root) throw new CliError("kit_not_found", "Use the exact kit folder.", "not_found");
          // Bind the signed identity before waiting. Hash the full kit only once, at read time.
          const before = pause === undefined ? undefined : await peekKit(root, keys);
          if (pause !== undefined) {
            await wait(pause);
            if (before?.dir !== root || realpathSync(root) !== root || !existsSync(join(root, MANIFEST_FILE))) {
              throw new CliError("kit_changed", "The kit folder changed.", "refused");
            }
          }
          const kit = await openKit(root, keys);
          if (kit.dir !== root || realpathSync(root) !== root || (before && kit.manifest_sha256 !== before.manifest_sha256)) {
            throw new CliError("kit_changed", "The kit folder changed.", "refused");
          }
          checkTime();
          const check = checkProgress(kit);
          checkTime();
          const line = check.state === "matched" ? "A running process matches this kit's verification record. Elapsed time " + check.elapsed_s + " s."
            : check.state === "unsupported" ? "Checking a background verification process requires Linux."
            : "Could not confirm a running verification for this kit.";
          return {
            command: "kit status", data: { run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id,
              verification_process: check, fresh_verification: false, service_checked: false },
            text: [line, "This does not establish the result or whether it was shared. Do not start another check.",
              "For the result, use kit verify --last with the original kit and model folders."].join("\n"),
          };
        }
        const home = readHome(root);
        if (!home) throw new CliError("kit_not_found", "No kit home found.", "not_found");
        const canonical = realpathSync(root);
        const invalid = () => new CliError("kit_home_invalid", "The kit selection changed or does not match the signed kits.", "refused");
        if (home.current === home.previous || sharedPath(canonical)) throw invalid();
        const checkSelection = (name: string, kit: Pick<LocalKit, "dir" | "manifest">) => {
          if (kit.dir !== join(canonical, name) || kit.manifest.run_id !== home.run_id || name !== "kit-" + kit.manifest.kit_id) throw invalid();
        };
        const original = new Map<string, string>();
        if (pause !== undefined) {
          for (const name of [home.current, home.previous]) {
            if (name === null) continue;
            const kit = await peekKit(homeKit(canonical, name), keys);
            checkSelection(name, kit);
            original.set(name, kit.manifest_sha256);
            checkTime();
          }
          await wait(pause);
          if (realpathSync(root) !== canonical || JSON.stringify(readHome(root)) !== JSON.stringify(home)) throw invalid();
        }
        const open = async (name: string) => {
          const kit = await openKit(homeKit(canonical, name), keys);
          checkSelection(name, kit);
          if (pause !== undefined && original.get(name) !== kit.manifest_sha256) throw invalid();
          checkTime();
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
        const pairs = new Map<string, "current" | "previous">();
        const current = slot(selected, home.current_model_ref, withProcess ? pair => pairs.set(pair, "current") : undefined);
        const previous = prior ? slot(prior, home.previous_model_ref, withProcess ? pair => pairs.set(pair, "previous") : undefined) : null;
        checkTime();
        const observation = withProcess ? observeDeploy(home.run_id, [canonical, selected.dir, ...(prior ? [prior.dir] : [])], pairs, reader) : null;
        if (realpathSync(root) !== canonical || JSON.stringify(readHome(root)) !== JSON.stringify(home)) throw invalid();
        checkTime();
        return {
          command: "kit status", data: { run_id: home.run_id, current, previous, service_checked: false, fresh_verification: false,
            ...(history && { history }), ...(observation && { deploy_process: observation }) },
          text: ["Local kit selection for run " + home.run_id,
            ...(history ? describeHistory(history, current, previous) : [...describe("Current", current), "", ...describe("Previous", previous)]),
            ...(observation ? ["", ...describeProcess(observation)] : []),
            "No new verification ran. Running services and hardware were not checked."].join("\n"),
        };
      } catch (error) {
        // Existing repair hints can include absolute paths or download commands.
        const e = error instanceof CliError ? error : undefined;
        if (e?.code === "call_cancelled") throw e;
        if (progress) throw new CliError(e?.code ?? "kit_home_invalid", "Could not confirm this kit folder.", e?.exit ?? "refused",
          "Use the exact signed kit folder from the download. Nothing was changed or sent.");
        const message = e?.code === "kit_not_found" ? "The kit home or a selected kit is missing."
          : e?.code === "kit_changed" ? "A selected kit no longer matches its signed files."
          : "Could not confirm the local kit selection.";
        throw new CliError(e?.code ?? "kit_home_invalid", message, e?.exit ?? "refused",
          "Check the kit home and its signed kit folders. Nothing was changed or sent.");
      }
    },
  };
}
