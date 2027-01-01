import { event, nextLine, shellProfileStep, type Io, type Next, type Result } from "../core/output.ts";
import type { Parsed } from "../core/args.ts";
import { CliError } from "../core/errors.ts";
import { withProfilePathChecks } from "../auth/store.ts";
import { localPreview, typedProfile, withProfile, type ProfileContext, type WorkspaceChoice } from "./context.ts";
import { typedSlug } from "../core/workspace-words.ts";

function workspaceChoice(profile: ProfileContext | undefined, p?: Parsed): WorkspaceChoice | undefined {
  if (!p || p.flags.has("agent-config") || localPreview(p.words[0]!, name => p.flags.has(name))) return;
  const [command, sub] = p.words;
  if (!profile && !["prepare", "stop", "deploy", "run", "check", "optimize", "runs", "kit"].includes(command!)) return;
  if (command === "kit" && sub !== "pull") return;
  if (profile) return { source: profile.selectedBy ?? "RIGHTNOW_PROFILE", id: profile.workspaceId, slug: profile.workspace,
    ...(profile.overridesProfile && { overrides: "RIGHTNOW_PROFILE" }) };
  return { source: p.flags.has("resume") ? "resume" : p.flags.has("workspace") || p.flags.has("workspace-id") ? "flag"
    : process.env.RIGHTNOW_TOKEN ? "RIGHTNOW_TOKEN" : "saved" };
}

const choiceLine = (c: WorkspaceChoice) => {
  const from = { flag: "command line", saved: "saved sign-in", resume: "saved run", RIGHTNOW_PROFILE: "RIGHTNOW_PROFILE", RIGHTNOW_TOKEN: "RIGHTNOW_TOKEN" };
  return `Workspace ${[c.id ? typedSlug(c.slug) : c.slug, c.id].filter(Boolean).join(" / ")} from ${from[c.source]}${c.overrides ? " over RIGHTNOW_PROFILE" : ""}.`;
};

// Prepare saves its answer for later calls, including tools. Put a typed name
// on the shell's copy only, after the preparation has finished saving it.
function preparationLines(result: Result, profile: ProfileContext, name: string): Result {
  const data = result.data as { resume?: Next } | undefined;
  let human = result.human;
  const copy = (step: Next) => {
    const command = step.argv[1]!, args = step.arguments;
    const local = command === "connect" || command === "models";
    if ((!local && command !== "prepare" && command !== "check") || localPreview(command, key => args[key] !== undefined) ||
        (!local && args["workspace-id"] !== profile.workspaceId) ||
        (step.arguments.workspace !== undefined && step.arguments.workspace !== profile.workspace)) return step;
    const named = shellProfileStep(step, name);
    if (named !== step && human && human.wait_command === nextLine(step, true)) {
      human = { ...human, wait_command: nextLine(named, true), then: undefined };
    }
    return named;
  };
  const next = result.next?.map(copy), ifYes = result.ifYes && copy(result.ifYes);
  const resume = data?.resume && copy(data.resume);
  return { ...result, next, ifYes, human, ...(resume && { data: { ...data, resume } }) };
}

/** The shell owns selection. A tool can neither select another profile nor
 * make its local name part of the command, progress or continuation. */
export function runWithProfile(profile: ProfileContext | undefined, io: Io, run: () => Promise<Result>, p?: Parsed): Promise<Result> {
  // Whoever typed a workspace, or has one sign-in, knows it. Only a profile of this shell chooses one without a word.
  const choice = workspaceChoice(profile, p), tells = choice?.source === "RIGHTNOW_PROFILE" || choice?.overrides !== undefined;
  return withProfile(profile, async () => {
    if (profile?.tokenOverride) {
      if (io.json) event(io, { event: "token_from_env", token_from_env: true });
      else io.err("RIGHTNOW_TOKEN takes precedence over the selected profile's saved sign-in.");
    }
    try {
      const answer = await (profile && !profile.tokenOverride ? withProfilePathChecks(run) : run());
      const name = io.entry === "shell" && typedProfile("prepare");
      const result = name && profile && !profile.tokenOverride ? preparationLines(answer, profile, name) : answer;
      if (!tells || !choice?.id) return result;
      if (!io.json) return { ...result, tail: [...(result.tail ?? []), choiceLine(choice)] };
      return { ...result, data: { ...result.data as object, workspace_choice: choice } };
    } catch (e) {
      if (tells && choice?.id && e instanceof CliError && e.code !== "usage") {
        if (io.json) Object.assign(e, { data: { ...e.data, workspace_choice: choice } });
        else io.err(choiceLine(choice));
      }
      throw e;
    }
  }, choice);
}
