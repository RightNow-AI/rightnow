import { apiBase } from "../api/client.ts";
import type { Env, Session } from "../auth/session.ts";
import type { Command, Param } from "../commands.ts";
import { only, str, type Parsed } from "../core/args.ts";
import { usage } from "../core/errors.ts";
import { helpExample, type Io, type Result } from "../core/output.ts";
import { expectedWorkspace, pinOf, readCommand, readFlags, readWorkspaceId, type RunScope } from "../core/read-workspace.ts";
import { activeProfile } from "./context.ts";
import { checkResumeName, loadRunReference, saveRunReference, unavailable } from "./run-record.ts";
import { personalTerminal } from "./profiles.ts";

export const RESUME_PARAMS: Param[] = [
  { name: "save-resume", type: "string", mcp: false, description: "Save a checked run under a local name for 30 days. Use the original workspace and workspace-id in your own terminal. Signing out removes the saved names." },
  { name: "resume", type: "string", mcp: false, description: "Read that same run once in your own terminal. Give the saved name instead of a run ID. No new request for optimization." },
];

const bindings = ["workspace", "workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings"];

// Reject captured shells before even resolving an optional profile.
export function checkResumeTerminal(p: Parsed, io: Io, env: Env = process.env): void {
  if (!p.flags.has("save-resume") && !p.flags.has("resume")) return;
  if (!personalTerminal(io, env)) throw usage("Save or resume a run only in your own interactive terminal.");
  if (p.rest.length || p.flags.has("json") || p.flags.has("help")) throw usage("Use only the saved run options in your terminal.");
  if (p.flags.has("resume")) {
    // Before profile selection only its name may accompany --resume.
    // Once selected, applyProfile has added both workspace checks itself.
    const allowed = activeProfile() ? ["resume", "workspace", "workspace-id"] : ["resume", "profile"];
    if (p.words.length !== 1 || [...p.flags.keys()].some(key => !allowed.includes(key))) {
      throw usage("Use --resume with only the saved name, without a run ID or other run options.");
    }
  }
}

function prepare(p: Parsed, io: Io, env: Env): Parsed {
  checkResumeTerminal(p, io, env);
  const resume = str(p, "resume"), save = str(p, "save-resume");
  if (resume !== undefined) {
    only(p, ["resume", "workspace", "workspace-id"]);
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
    if (!pinOf(p) || !expectedWorkspace(p)) throw usage("Keep the original --workspace and --workspace-id to save this run.");
  }
  return p;
}

/** Expand to the original one-shot read before establishing the workspace
 * and model constraints. Never pick from a list, open a page or repeat Start. */
export function resumableRead(action: Command["run"]): Command["run"] {
  const run = readCommand(action);
  return (p, io) => run(prepare(p, io, process.env), io);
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
