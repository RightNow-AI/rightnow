import { apiBase } from "../api/client.ts";
import type { Env, Session } from "../auth/session.ts";
import type { Command, Param } from "../commands.ts";
import { bool, only, str, type Parsed } from "../core/args.ts";
import { usage } from "../core/errors.ts";
import { helpExample, type Io, type Result } from "../core/output.ts";
import { expectedWorkspace, pinOf, readCommand, readFlags, readWorkspaceId, type RunScope } from "../core/read-workspace.ts";
import { readRunOnly, runOnlyEntry } from "../core/run-only.ts";
import { heldToNpm } from "../core/npm-program.ts";
import { activeProfile } from "./context.ts";
import { checkResumeName, loadRunReference, saveRunReference, unavailable } from "./run-record.ts";
import { personalTerminal } from "./profiles.ts";

export const RESUME_PARAMS: Param[] = [
  { name: "save-resume", type: "string", mcp: false, description: "Save a checked run under a local name for 30 days. Use the original workspace and workspace-id in your own terminal. Signing out removes the saved names." },
  { name: "resume", type: "string", mcp: false, description: "Read that same run once in your own terminal. Give the saved name instead of a run ID. No new request for optimization." },
  { name: "agent-config", type: "boolean", mcp: false, description: "With --resume, recheck the saved run and print a private MCP entry for status only. Includes run and workspace IDs, slug and checks. Writes no settings." },
];

const bindings = ["workspace", "workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings"] as const;

// Reject captured shells before even resolving an optional profile.
export function checkResumeTerminal(p: Parsed, io: Io, env: Env = process.env): void {
  const handoff = p.flags.has("agent-config");
  if (!p.flags.has("save-resume") && !p.flags.has("resume") && !handoff) return;
  if (!personalTerminal(io, env)) throw usage("Save or resume a run only in your own interactive terminal.");
  if (p.rest.length || p.flags.has("json") || p.flags.has("help")) throw usage("Use only the saved run options in your terminal.");
  if (handoff && (!p.flags.has("resume") || !bool(p, "agent-config"))) throw usage("Use --agent-config with --resume NAME.");
  if (handoff && env.RIGHTNOW_TOKEN !== undefined) throw usage("Use your saved sign-in for a run entry.");
  if (p.flags.has("resume")) {
    // Once selected, applyProfile has added both workspace checks itself.
    const allowed = activeProfile() ? ["resume", "workspace", "workspace-id"] : ["resume", "profile"];
    if (handoff) allowed.push("agent-config");
    if (p.words.length !== 1 || [...p.flags.keys()].some(key => !allowed.includes(key))) {
      throw usage("Use --resume with only the saved name, without a run ID or other run options.");
    }
  }
}

function prepare(p: Parsed, io: Io, env: Env): Parsed {
  checkResumeTerminal(p, io, env);
  const resume = str(p, "resume"), save = str(p, "save-resume");
  if (resume !== undefined) {
    only(p, ["resume", "workspace", "workspace-id", "agent-config"]);
    checkResumeName(resume);
    const { id, scope } = loadRunReference(resume, apiBase(env), env);
    const slug = pinOf(p), workspace = expectedWorkspace(p);
    if ((slug && slug !== scope.workspace) || (workspace && workspace !== scope["workspace-id"])) throw unavailable();
    const flags = new Map<string, string | true>();
    for (const [key, value] of Object.entries(scope)) if (value !== undefined) flags.set(key, value);
    return { ...p, words: ["run", id], flags };
  }
  if (save !== undefined) {
    only(p, ["save-resume", ...bindings]);
    checkResumeName(save);
    if (!pinOf(p) || !expectedWorkspace(p)) throw usage("Keep the original --workspace-id and add --workspace SLUG to save this run. rightnow whoami shows it.");
  }
  return p;
}

/** Expand to the original one-shot read before establishing the workspace
 * and model constraints. Never pick from a list, open a page or repeat Start. */
export function resumableRead(action: Command["run"]): Command["run"] {
  const run = readCommand(action);
  return (p, io) => {
    const prepared = prepare(p, io, process.env);
    if (!p.flags.has("agent-config")) return run(prepared, io);
    const name = str(p, "resume")!;
    const id = prepared.words[1]!;
    const selection = readRunOnly({ ...prepared, flags: new Map(prepared.flags).set("run-only", id) });
    // Keep this read inside the normal identity checks. The saved name is
    // never a server argument and cannot be resolved by an MCP host.
    return readCommand(async (checked, target) => {
      const result = await action(checked, target);
      const data = result.data as { id?: unknown; review_required?: unknown };
      if (result.exit || target.signal?.aborted || !personalTerminal(target, process.env) ||
          data?.id !== id || data.review_required || readWorkspaceId() !== selection["workspace-id"]) {
        throw unavailable("The saved run could not be confirmed. No agent entry was prepared.");
      }
      // A sign-out, expiry or replacement during the read invalidates the name.
      const now = loadRunReference(name, apiBase(process.env), process.env);
      if (now.id !== id || bindings.some(key => now.scope[key] !== prepared.flags.get(key))) throw unavailable();
      await heldToNpm();
      const entry = runOnlyEntry(selection);
      target.err("Keep this entry private. It includes the run and workspace IDs, slug and checks. Use the same sign-in and profile. No settings were written.");
      return { command: "run", data: entry, text: JSON.stringify(entry) };
    })(prepared, io);
  };
}

export async function saveConfirmedRun(p: Parsed, session: Session, id: string, result: Result, io: Io): Promise<Result> {
  const name = str(p, "save-resume");
  if (name === undefined) return result;
  const scope: RunScope = readFlags(id, true);
  if (result.exit || io.signal?.aborted || !scope["run-settings"] || !scope["workspace-id"] ||
      readWorkspaceId() !== scope["workspace-id"] || session.base !== apiBase(session.env)) {
    throw unavailable("The original run and its settings could not be confirmed. Nothing was saved.");
  }
  await saveRunReference(name, { id, scope }, session, Date.now(), io.signal);
  const line = "rightnow run --resume" + (name.startsWith("-") ? "=" : " ") + name;
  return { ...result, tail: [...(result.tail ?? []), "Saved here for 30 days or until sign-out.",
    ...(activeProfile() ? ["Keep the same profile in this terminal."] : []),
    helpExample(line, io.tty?.out === true)] };
}
