import { inCi } from "../auth/login.ts";
import type { Command, Param } from "../commands.ts";
import { agentAbove, agentMarks, agentsOwn } from "../core/agent.ts";
import { bool, only, req, str, type Parsed } from "../core/args.ts";
import { usage } from "../core/errors.ts";
import { positional } from "../core/files.ts";
import type { Io, Result } from "../core/output.ts";
import { screensAsked } from "../interactive.ts";
import type { ProfileContext } from "./context.ts";
import { listProfiles, loadProfile, saveProfile, type Profile } from "./store.ts";

const PROFILE_NAME: Param = {
  name: "name", type: "string", positional: true, required: true,
  description: "Local name. Start with a lowercase letter. Use at most 32 lowercase letters, digits, underscores or dashes.",
};
const KIT_TERMINAL = "Kit commands need a separate terminal without a profile.";
const ENV_HELP = "Keep RIGHTNOW_PROFILE in the same shell for model checks and runs. " + KIT_TERMINAL + " RIGHTNOW_TOKEN takes precedence over the profile's sign-in.";
const DOWNLOAD_HELP = "Nothing was sent or changed. Keep this profile here.\n" +
  "Use a separate terminal on the kit machine with no profile selected.\n" +
  "Check the original workspace slug and API ID with\nrightnow whoami --json\n" +
  "Stop if either differs. Keep the same run ID and --no-send.";
const MANAGE = { shellOnly: true, sendsOut: false } as const;
const SCOPE = { name: "workspace", type: "string", required: true, description: "The slug from data.workspace.slug in rightnow whoami --json." } as const;
const ID = { name: "workspace-id", type: "string", required: true, description: "The API ID from data.workspace.id in rightnow whoami --json. The browser ID can differ." } as const;

type Env = Record<string, string | undefined>;

function requireShell(io: Io): void {
  if (io.entry !== "shell") throw usage("Manage local profiles in your own terminal.");
}

const LOCAL_LIST = "Run rightnow profile list in your own terminal outside an editor or agent.";

// --human changes formatting only. It cannot make a captured terminal private.
const terminalHere = (io: Io, env: Env): boolean => io.entry === "shell" && !io.json && io.tty?.out === true && io.tty.err === true &&
  process.stdin.isTTY === true && !inCi(env);
export const personalTerminal = (io: Io, env: Env): boolean => terminalHere(io, env) && !agentMarks(env);
/** The terminal of an editor, with no mark of an agent of its own, here or in a program above: a person can sit there, and so can the editor's agent. */
export const editorTerminal = (io: Io, env: Env, above = (): boolean => agentAbove(undefined, undefined, agentsOwn)): boolean =>
  terminalHere(io, env) && agentMarks(env) && !agentsOwn(env) && !above();
/**
 * Where our screens open: at a person's own terminal, and in an editor's for the one call that asked for them (interactive.ts).
 * It decides how something looks and whether a list can be picked from. It is never a yes: those ask personHere.
 */
export const screensHere = (io: Io, env: Env, above?: () => boolean): boolean => personalTerminal(io, env) || (screensAsked() && editorTerminal(io, env, above));
/**
 * Whether a person sits here themselves, for every yes that starts something on somebody's computer: the lending of it, a
 * look beside their server, the start of a kit. A coding agent can open a terminal of its own and take its marks away from
 * it, so the programs above this one count too. An agent brings the yes of its person as a code instead (core/asking.ts).
 */
export const personHere = (io: Io, env: Env, above: () => boolean = agentAbove): boolean => personalTerminal(io, env) && !above();

function listEntry(p: Profile, env: Env): string {
  return p.name + (p.environment ? " (" + p.environment + ")" : "") +
    (p.name === env.RIGHTNOW_PROFILE ? "  [selected]" : "") + "\n  " + p.workspace + "  " + p.workspace_id;
}

function selectionNotice(env: Env, selected: boolean, view: "single" | "list"): string {
  const token = env.RIGHTNOW_TOKEN ? "RIGHTNOW_TOKEN is set and takes precedence over the saved sign-in.\n" : "";
  const action = selected ? "Keep RIGHTNOW_PROFILE set"
    : view === "single" ? "This profile is not selected. To use it, set RIGHTNOW_PROFILE to its name"
    : (env.RIGHTNOW_PROFILE ? "RIGHTNOW_PROFILE does not match a saved profile.\n" : "") + "Set RIGHTNOW_PROFILE to a saved name";
  return token + action + " in this shell for model checks and runs.\n" + KIT_TERMINAL;
}

function single(p: Profile, io: Io, save: boolean, env: Env): Result {
  // Only an explicit list can display aliases or environment labels.
  const description = personalTerminal(io, env) ? "Workspace  " + p.workspace + "\nAPI workspace ID  " + p.workspace_id : LOCAL_LIST;
  const selected = p.name === env.RIGHTNOW_PROFILE;
  return {
    command: save ? "profile save" : "profile show",
    data: { verified: false, selected,
      token_override: !!env.RIGHTNOW_TOKEN, ...(save ? { saved: true } : {}) },
    text: [save ? "Saved a local profile." : "Local profile", description, "Workspace access has not been checked.", selectionNotice(env, selected, "single")].join("\n"),
  };
}

export const profileCommands = (env: Env): Command[] => [
  {
    ...MANAGE, words: ["profile", "save"], readOnly: false, changesMachine: true,
    summary: "Save a new local profile. No sign-in or workspace change. " + ENV_HELP,
    params: [PROFILE_NAME, SCOPE, ID, { name: "environment", type: "string", description: "Optional local label in the profile name format. Never selects a service address." }],
    async run(p, io) {
      requireShell(io);
      only(p, ["workspace", "workspace-id", "environment"]);
      const profile = {
        name: positional(p, 2, "profile name"), workspace: req(p, "workspace", "give the workspace slug"),
        workspace_id: req(p, "workspace-id", "give the API workspace ID"), environment: str(p, "environment") ?? null,
      };
      saveProfile(profile, env);
      return single(profile, io, true, env);
    },
  },
  {
    ...MANAGE, words: ["profile", "list"], readOnly: true,
    summary: "List profiles locally. JSON and redirected output omit names and environment labels.",
    params: [],
    async run(p, io) {
      requireShell(io);
      only(p, []);
      if (p.words.length !== 2) throw usage("rightnow profile list takes no profile name.");
      const profiles = listProfiles(env);
      const count = profiles.length;
      const selected = profiles.some(p => p.name === env.RIGHTNOW_PROFILE);
      const lines = count === 0 ? ["No local profiles. See rightnow profile save --help."] :
        personalTerminal(io, env) ? profiles.map(p => listEntry(p, env)) : [count + (count === 1 ? " local profile." : " local profiles."), LOCAL_LIST];
      return { command: "profile list", data: { count, selected, token_override: !!env.RIGHTNOW_TOKEN }, text: [...lines, selectionNotice(env, selected, "list")].join("\n") };
    },
  },
  {
    ...MANAGE, words: ["profile", "show"], readOnly: true,
    summary: "Show the saved workspace without checking access. " + ENV_HELP,
    params: [PROFILE_NAME],
    async run(p, io) {
      requireShell(io);
      only(p, []);
      return single(loadProfile(positional(p, 2, "profile name"), env).profile, io, false, env);
    },
  },
];

export const PROFILE_COMMANDS = profileCommands(process.env);

const SUPPORTED = new Set(["login", "whoami", "logout", "catalog", "check", "runs", "run", "logs", "optimize", "place"]);
const LOCAL = new Set(["version", "upgrade", "uninstall", "completion", "guide", "gpu-test", "trace import", "trace check", "trace show"]);

export function withProfileOption(cmd: Command): Command {
  const key = cmd.words.join(" ");
  if (!SUPPORTED.has(key)) return cmd;
  const help = key === "whoami" || key === "logout"
    ? "Use this local profile. Its name must match RIGHTNOW_PROFILE if set."
    : "Match the name set in RIGHTNOW_PROFILE. Keep it set for model checks and runs.";
  return { ...cmd, params: [...cmd.params, { name: "profile", type: "string", mcp: false, description: help }] };
}

/** Whose workspace a profile gave alone: nobody typed it for this very call, so it is no yes to share anything with it. */
export const PROFILE_CHOSE = new WeakSet<Parsed>();
/** Main calls this after help and before launching the command. An assertion about
 * a workspace is never evidence of login, server identity or a reviewed order. */
export function applyProfile(p: Parsed, cmd: Command, env: Env = process.env): ProfileContext | undefined {
  const key = cmd.words.join(" ");
  const explicit = str(p, "profile");
  const chosen = env.RIGHTNOW_PROFILE || undefined;
  if (explicit === undefined && chosen === undefined) return;
  // Preview validates typed values only. An inherited selection must never
  // cause a local file read, even for an unknown or broken profile.
  if (key === "check" && bool(p, "dry-run")) {
    if (explicit === undefined) return;
    throw usage("A local preview cannot read a profile.", "Leave out --profile. Enter the workspace values directly if you want their format checked.");
  }
  if (!SUPPORTED.has(key)) {
    if (explicit === undefined && (cmd.words[0] === "profile" || LOCAL.has(key))) return;
    const download = key === "kit pull" || (key === "deploy" && !["stop", "stop-instance", "resume-kit", "start", "yes"].some(k => p.flags.has(k)));
    const message = "This command cannot use a local profile.";
    // The text version must keep --json. Plain whoami omits the API workspace ID.
    if (download) throw Object.assign(usage(message, DOWNLOAD_HELP), { person: DOWNLOAD_HELP });
    throw usage(message, "Keep the original selection. Nothing was sent or changed.");
  }
  if (chosen && explicit !== undefined && explicit !== chosen) {
    throw usage("--profile does not match RIGHTNOW_PROFILE.", "Check the selected profile. Nothing was sent or changed.");
  }
  // A follow-up command or sign-in wait cannot carry a local name into an agent.
  // Make the caller keep the same scoped store throughout that workflow.
  if (!chosen && key !== "whoami" && key !== "logout") {
    throw usage("Use RIGHTNOW_PROFILE for commands with follow-up steps.", ENV_HELP);
  }
  const { context } = loadProfile(explicit ?? chosen!, env);
  if (key === "logout" && context.tokenOverride) {
    throw usage("RIGHTNOW_TOKEN takes precedence over the saved sign-in.", "Nothing was changed. To end the saved sign-in, use a shell without RIGHTNOW_TOKEN and confirm the profile first.");
  }
  const slug = str(p, "workspace");
  const id = str(p, "workspace-id");
  if ((slug !== undefined && slug !== context.workspace) || (id !== undefined && id !== context.workspaceId)) {
    throw usage("The workspace does not match the selected profile.", "Keep the original workspace. Review the profile and both workspace values before continuing.");
  }
  if (key === "optimize" && (!slug || !id || !/^[a-f0-9]{64}$/.test(str(p, "check-sha256") ?? ""))) {
    throw usage("Keep both workspace values and the check from the original reviewed command.", "Do not submit again. Confirm the original request and workspace first.");
  }
  p.flags.delete("profile");
  if (key !== "whoami" && key !== "logout" && key !== "optimize" && key !== "catalog") {
    if (id === undefined) PROFILE_CHOSE.add(p);
    p.flags.set("workspace", context.workspace);
    if (key !== "login") p.flags.set("workspace-id", context.workspaceId);
  }
  return context;
}
