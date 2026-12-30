import { apiBase } from "../api/client.ts";
import type { Env, Session } from "../auth/session.ts";
import type { Command, Param } from "../commands.ts";
import { bool, only, str, type Parsed } from "../core/args.ts";
import { CliError, isWorkspaceMismatch, usage } from "../core/errors.ts";
import { helpExample, nextLine, nextStep, type Io, type Result } from "../core/output.ts";
import { expectedWorkspace, pinOf, readCommand, readFlags, readWorkspaceId, readWorkspaceSlug, type RunScope } from "../core/read-workspace.ts";
import { readRunOnly, runOnlyEntry } from "../core/run-only.ts";
import { selectedFiles } from "../core/run-settings.ts";
import { heldToNpm } from "../core/npm-program.ts";
import { activeProfile, typedProfile } from "./context.ts";
import { checkResumeName, loadRunReference, saveRunReference, unavailable } from "./run-record.ts";
import { copyParsed, personalTerminal } from "./profiles.ts";

export const RESUME_PARAMS: Param[] = [
  { name: "save-resume", type: "string", mcp: false, description: "Save a checked run under a local name for 30 days. Keep the original workspace ID in your own terminal. Signing out removes the saved names." },
  { name: "resume", type: "string", mcp: false, description: "Read that run in your own terminal, optionally with --watch or --open. Give the saved name instead of a run ID. No new request for optimization." },
  { name: "agent-config", type: "boolean", mcp: false, description: "With --resume, recheck the saved run and print a private MCP entry for status only. Includes run and workspace IDs, slug and checks. Writes no settings." },
];

const bindings = ["workspace", "workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings"] as const;

// Reject captured shells before even resolving an optional profile.
export function checkResumeTerminal(p: Parsed, io: Io, env: Env = process.env): void {
  // Both the shell (before Ctrl-C is wired) and tool calls enter here.
  if (p.flags.get("until") === "done" && !p.flags.has("wait")) p.flags.set("wait", true);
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
    else allowed.push("watch", "open");
    if (p.words.length !== 1 || [...p.flags.keys()].some(key => !allowed.includes(key))) {
      throw usage("Use --resume NAME with --watch or --open, or with --agent-config alone.");
    }
  }
}

function prepare(p: Parsed, io: Io, env: Env): Parsed {
  checkResumeTerminal(p, io, env);
  const resume = str(p, "resume"), save = str(p, "save-resume");
  if (resume !== undefined) {
    only(p, ["resume", "workspace", "workspace-id", "agent-config", "watch", "open"]);
    checkResumeName(resume);
    const { id, scope } = loadRunReference(resume, apiBase(env), env);
    const slug = pinOf(p), workspace = expectedWorkspace(p);
    if ((slug && slug !== scope.workspace) || (workspace && workspace !== scope["workspace-id"])) throw unavailable();
    const flags = new Map<string, string | true>();
    for (const [key, value] of Object.entries(scope)) if (value !== undefined) flags.set(key, value);
    for (const key of ["watch", "open"]) if (bool(p, key)) flags.set(key, true);
    const prepared = copyParsed(p, { words: ["run", id], flags });
    names.set(prepared, resume);
    return prepared;
  }
  if (save !== undefined) {
    only(p, ["save-resume", ...bindings]);
    checkResumeName(save);
    if (!expectedWorkspace(p)) throw usage("Keep the original --workspace-id to save this run. rightnow whoami shows it.");
  }
  return p;
}

// A name stays outside the arguments that can become a follow-up.
const names = new WeakMap<Parsed, string>();
export const resumedRun = (p: Parsed) => names.has(p);
export function confirmResume(p: Parsed): boolean {
  const name = names.get(p);
  if (!name) return false;
  const now = loadRunReference(name, apiBase(process.env), process.env);
  if (now.id !== p.words[1] || bindings.some(key => now.scope[key] !== p.flags.get(key)) ||
      readWorkspaceId() !== now.scope["workspace-id"]) throw unavailable();
  return true;
}

function resumeError(e: unknown): never {
  if (e instanceof CliError) {
    const message = e.code === "run_identity_mismatch" ? "This run no longer matches the saved details, so check the original ID and settings on its page."
      : isWorkspaceMismatch(e) ? "This sign-in cannot confirm the saved workspace, so check the original profile with rightnow whoami."
      : e.code === "signed_out" || e.code === "token_expired"
        ? process.env.RIGHTNOW_TOKEN ? "The token no longer works, so check RIGHTNOW_TOKEN and run rightnow whoami."
          : "Your sign-in ended, so run rightnow login in the original profile." : null;
    if (message) throw Object.assign(new CliError(e.code, message, e.exit, undefined, { retry: false }), { title: message, person: "" });
  }
  throw e;
}

/** Expand to the original run before establishing the workspace
 * and model constraints. Never pick from a list or repeat Start. */
export function resumableRead(action: Command["run"]): Command["run"] {
  const run = readCommand(action);
  return (p, io) => {
    const prepared = prepare(p, io, process.env);
    if (!p.flags.has("agent-config")) return names.has(prepared) ? run(prepared, io).catch(resumeError) : run(prepared, io);
    const id = prepared.words[1]!;
    const selection = readRunOnly(copyParsed(prepared, { flags: new Map(prepared.flags).set("run-only", id) }));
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
      confirmResume(prepared);
      await heldToNpm();
      // The verified read may have replaced a legacy commit with the folder's file list.
      const scope: RunScope = readFlags(id, true);
      const entry = runOnlyEntry(selection.revision && !scope.revision && selectedFiles(scope["run-settings"])
        ? { ...selection, revision: undefined, "run-model-sha256": undefined, "run-settings": scope["run-settings"] }
        : selection);
      target.err("Keep this entry private. It includes the run and workspace IDs, slug and checks. Use the same sign-in and profile. No settings were written.");
      return { command: "run", data: entry, text: JSON.stringify(entry) };
    })(prepared, io);
  };
}

/** A suggestion only. The later save must read and verify this same run again. */
export function offerResume(p: Parsed, id: string, io: Io): void {
  if (names.has(p) || io.signal?.aborted || !personalTerminal(io, process.env)) return;
  const scope: RunScope = readFlags(id, true);
  if (!scope["workspace-id"] || !scope["run-settings"]) return;
  const line = nextStep(["run"], { name: "id", value: id }, { ...scope, "save-resume": "NAME" });
  io.err("To save this run, replace NAME in " + nextLine(line));
}

export async function saveConfirmedRun(p: Parsed, session: Session, id: string, result: Result, io: Io): Promise<Result> {
  const name = str(p, "save-resume");
  if (name === undefined) return result;
  const scope: RunScope = readFlags(id, true);
  scope.workspace ??= readWorkspaceSlug();
  if (result.exit || io.signal?.aborted || !scope["run-settings"] || !scope["workspace-id"] || !scope.workspace ||
      readWorkspaceId() !== scope["workspace-id"] || session.base !== apiBase(session.env)) {
    throw unavailable("The original run and its settings could not be confirmed. Nothing was saved.");
  }
  await saveRunReference(name, { id, scope }, session, Date.now(), io.signal);
  const profile = typedProfile("run");
  const line = "rightnow run --resume" + (name.startsWith("-") ? "=" : " ") + name + (profile ? " --profile " + profile : "");
  return { ...result, tail: [...(result.tail ?? []), "Saved here for 30 days or until sign-out.",
    ...(activeProfile() && !profile ? ["Keep the same profile in this terminal."] : []),
    helpExample(line, io.tty?.out === true)] };
}
