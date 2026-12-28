import { ID } from "../kit/manifest.ts";
import { requireRunId, requireRunSelection, str, type Parsed } from "./args.ts";
import { usage } from "./errors.ts";
import { mcpEntry } from "./output.ts";
import { checkedRunModelHash, checkedRunPageHash, expectedWorkspace, pinOf, resolvedRevision } from "./read-workspace.ts";
import { checkedRunSettings } from "./run-settings.ts";

/** A person sets the scope at launch. No API lookup or profile read during discovery. */
export const RUN_ONLY_PARAMS = [
  { name: "workspace", type: "string", description: "With --run-only, require the original workspace slug." },
  { name: "workspace-id", type: "string", description: "With --run-only, require the API workspace ID from whoami, never the browser ID." },
  { name: "revision", type: "string", description: "With --run-only, keep the original model commit when supplied." },
  { name: "run-model-sha256", type: "string", description: "With --run-only, keep the model check with its revision." },
  { name: "run-page-sha256", type: "string", description: "With --run-only, keep the original page check." },
  { name: "run-settings", type: "string", description: "With --run-only, keep the settings check from the same run." },
] as const;

export type RunOnly = Readonly<{
  id: string; workspace: string; "workspace-id": string;
  revision?: string; "run-model-sha256"?: string; "run-page-sha256"?: string; "run-settings"?: string;
}>;

/** The same scoped entry for typed and confirmed saved runs. Never copy
 * flags, credentials or profile names from the calling terminal. */
export function runOnlyEntry(selection: RunOnly) {
  const entry = mcpEntry(process.execPath, process.platform, "run-only");
  const args = entry.mcpServers.rightnow.args;
  args.push(selection.id);
  for (const { name } of RUN_ONLY_PARAMS) {
    const value = selection[name];
    if (value !== undefined) args.push("--" + name, value);
  }
  return entry;
}

export function readRunOnly(p: Parsed): RunOnly {
  const id = str(p, "run-only");
  if (!id || !ID.test(id)) throw usage("Use --run-only with the ID of an existing run.");
  requireRunSelection(id);
  requireRunId(id, "Use --run-only with the ID of an existing run.");
  const slug = pinOf(p), workspace = expectedWorkspace(p);
  if (!slug || !workspace || ["ID", "WORKSPACE_ID", "API_WORKSPACE_ID"].includes(workspace)) {
    throw usage("Keep both --workspace and --workspace-id from the original sign-in.");
  }
  const revision = str(p, "revision"), model = str(p, "run-model-sha256");
  const page = str(p, "run-page-sha256"), settings = str(p, "run-settings");
  if ((revision !== undefined && !resolvedRevision(revision)) ||
      (model !== undefined && (!revision || !checkedRunModelHash(model))) ||
      (page !== undefined && !checkedRunPageHash(page)) ||
      (settings !== undefined && !checkedRunSettings(settings))) {
    throw usage("Keep the complete revision, model, page and settings checks from the original run.");
  }
  return Object.freeze({ id, workspace: slug, "workspace-id": workspace,
    ...(revision && { revision }), ...(model && { "run-model-sha256": model }),
    ...(page && { "run-page-sha256": page }), ...(settings && { "run-settings": settings }) });
}
