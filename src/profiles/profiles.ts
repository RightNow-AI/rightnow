import { apiBase } from "../api/client.ts";
import { inCi } from "../auth/login.ts";
import { store } from "../auth/store.ts";
import type { Command, Param } from "../commands.ts";
import { agentAbove, agentMarks, agentsOwn } from "../core/agent.ts";
import { bool, only, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { positional } from "../core/files.ts";
import type { Io, Result } from "../core/output.ts";
import { screensAsked } from "../interactive.ts";
import { localPreview, selectedProfile, TAKES_PROFILE as SUPPORTED, withProfile, type ProfileContext } from "./context.ts";
import { listProfiles, loadProfile, saveProfile, type Profile } from "./store.ts";

const PROFILE_NAME: Param = {
  name: "name", type: "string", positional: true, required: true,
  description: "Local name. Start with a lowercase letter. Use at most 32 lowercase letters, digits, underscores or dashes.",
};
const KIT_TERMINAL = "Keep the workspace for deploy and kit pull. A kit key stays separate.";
const ENV_HELP = "Use --profile for one command or RIGHTNOW_PROFILE for this shell. " + KIT_TERMINAL + " RIGHTNOW_TOKEN takes precedence over the profile's sign-in.";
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
/**
 * The terminal of an editor, with no mark of an agent of its own, here or in a program above. Its person types there, so it is
 * theirs for everything that is only shown. An agent that leaves no mark can type there too, and nobody can tell it apart. So
 * no yes hangs on this alone: see personHere.
 */
export const editorTerminal = (io: Io, env: Env, above = (): boolean => agentAbove(undefined, undefined, agentsOwn)): boolean =>
  terminalHere(io, env) && agentMarks(env) && !agentsOwn(env) && !above();
/**
 * Where our screens open: at a person's own terminal, inside an editor as well. It decides how something looks and whether a
 * list can be picked from. It is never a yes: those ask personHere.
 */
export const screensHere = (io: Io, env: Env, above?: () => boolean): boolean => personalTerminal(io, env) || editorTerminal(io, env, above);
/**
 * Where a line that somebody typed goes on to RightNow after saying what it sends, with no question of its own: at a person's own
 * terminal, and in an editor's only where that one call asked for our screens (interactive.ts). In an editor an agent can have
 * typed it, so there the yes comes back as a code, as it does for every agent.
 */
export const sendsHere = (io: Io, env: Env): boolean => personalTerminal(io, env) || (screensAsked() && editorTerminal(io, env));
/**
 * Whether a person sits here themselves, for every yes that starts something on somebody's computer: the lending of it, a
 * look beside their server, the start of a kit. A coding agent can open a terminal of its own and take its marks away from
 * it, so the programs above this one count too. An editor's terminal counts as nobody's here, since its agent may be the one
 * that types. Whoever is no person by this brings the person's yes as a code instead (core/asking.ts).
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

const LOCAL = new Set(["version", "upgrade", "changelog", "report", "uninstall", "completion", "guide", "gpu-test", "trace import", "trace check", "trace show",
  "kit check", "kit status", "kit manifest", "kit warm", "kit serve", "kit rollback"]);

export function withProfileOption(cmd: Command): Command {
  const key = cmd.words.join(" ");
  if (!SUPPORTED.has(key)) return cmd;
  const help = "Use this profile over RIGHTNOW_PROFILE.";
  return { ...cmd, params: [...cmd.params, { name: "profile", type: "string", mcp: false, description: help }] };
}

// The ordinary record has an ID and a display name, never a verified slug.
// This only chooses a folder. The command still checks both pins itself.
function ordinaryFits(env: Env, id: string): boolean {
  if (env.RIGHTNOW_TOKEN) return false;
  try {
    const saved = withProfile(undefined, () => store.savedWorkspace(env));
    return saved?.id === id && saved.api === apiBase(env);
  } catch { return false; }
}

/** Whose workspace a profile gave alone: nobody typed it for this very call, so it is no yes to share anything with it. */
export const PROFILE_CHOSE = new WeakSet<Parsed>();
/** A derived command inherits how its workspace was chosen. Copying the options grants no consent. */
export function copyParsed(p: Parsed, changes: Partial<Parsed>): Parsed {
  const copy = { ...p, ...changes };
  if (PROFILE_CHOSE.has(p)) PROFILE_CHOSE.add(copy);
  return copy;
}

/** Main calls this after help and before launching the command. An assertion about
 * a workspace is never evidence of login, server identity or a reviewed order. */
export function applyProfile(p: Parsed, cmd: Command, env: Env = process.env, tool = false, firstOrder?: (p: Parsed) => boolean): ProfileContext | undefined {
  const key = cmd.words.join(" ");
  const explicit = str(p, "profile");
  const chosen = env.RIGHTNOW_PROFILE || undefined;
  // A copied workspace can find a profile when the current sign-in does not fit.
  // A tool never switches the host's sign-in. A local preview never opens a profile.
  const preview = localPreview(key, name => p.flags.has(name));
  const handoff = !tool && explicit === undefined && !preview &&
    ["prepare", "run", "runs", "logs", "stop", "check", "optimize", "deploy", "kit pull"].includes(key);
  if (explicit === undefined && !chosen && !(handoff && (p.flags.has("workspace-id") || p.flags.has("workspace")))) return;
  if (explicit === undefined && key === "setup agent" && (bool(p, "show") || bool(p, "dry-run"))) return;
  // Preview validates typed values only. An inherited selection must never
  // cause a local file read, even for an unknown or broken profile.
  if (preview) {
    if (explicit === undefined) return;
    throw usage("A local preview cannot read a profile.", "Leave out --profile. Enter the workspace values directly if you want their format checked.");
  }
  const local = key === "deploy" && (p.flags.has("resume-kit") || bool(p, "stop"));
  if (explicit === undefined && (local || LOCAL.has(key) || cmd.words[0] === "profile" ||
    (key === "kit verify" && !bool(p, "post")) || (key === "doctor" && !bool(p, "network")))) return;
  if ((tool && explicit !== undefined) || !SUPPORTED.has(key)) {
    throw usage("This command cannot use a local profile.", "Keep the original selection. Nothing was sent or changed.");
  }
  const slug = str(p, "workspace"), id = str(p, "workspace-id");
  let selection = explicit ?? chosen;
  let current: ReturnType<typeof loadProfile> | undefined;
  if (handoff && (id || slug)) {
    if (!chosen && id && ordinaryFits(env, id)) return;
    const fits = (p: Profile) => (!slug || slug === p.workspace) && (!id || id === p.workspace_id);
    if (chosen) {
      try { current = loadProfile(chosen, env); }
      catch (e) {
        // A workspace can override a missing shell selection. A damaged one was asked for.
        if (!(e instanceof CliError && e.code === "profile_not_found")) throw e;
      }
    }
    if (!current || !fits(current.profile)) {
      const matches = listProfiles(env, true, true).filter(fits);
      if (matches.length > 1) throw usage("Several profiles use that workspace.", "Give the original --profile.");
      if (matches.length === 1) selection = matches[0]!.name;
    }
  }
  if (selection === undefined) return;
  const { context } = current?.profile.name === selection ? current : loadProfile(selection, env);
  const overridesProfile = !!chosen && selection !== chosen;
  if (key === "logout" && context.tokenOverride) {
    throw usage("RIGHTNOW_TOKEN takes precedence over the saved sign-in.", "Nothing was changed. To end the saved sign-in, use a shell without RIGHTNOW_TOKEN and confirm the profile first.");
  }
  if ((slug !== undefined && slug !== context.workspace) || (id !== undefined && id !== context.workspaceId)) {
    throw usage("The workspace does not match the selected profile.", "Keep the original workspace. Review the profile and both workspace values before continuing.");
  }
  // The person's first line goes through orderHere. Its check gets the ID from a fresh whoami.
  const interactive = key === "optimize" && !tool && !context.tokenOverride && id === undefined && firstOrder?.(p);
  if (key === "optimize" && !interactive) {
    const digest = (name: string) => /^[a-f0-9]{64}$/.test(str(p, name) ?? "");
    // The joint page checks both digests and the retention terms against the recording and workspace itself.
    const approved = p.flags.has("models")
      ? digest("record-sha256") && digest("body-sha256") && !!str(p, "record-kept") && !p.flags.has("check-sha256") && !p.flags.has("start-only")
      : digest("check-sha256");
    if (!id || !approved) throw usage("Keep the workspace ID and the check from the original reviewed command.", "Do not submit again. Confirm the original request and workspace first.");
  }
  p.flags.delete("profile");
  // Status and stop of a local deployment must never turn into a download.
  // Connect checks the account in its own question. The recorder carries the workspace in --check-with.
  if (!local && !["connect", "models", "whoami", "logout", "catalog"].includes(key)) {
    if (id === undefined) PROFILE_CHOSE.add(p);
    p.flags.set("workspace", context.workspace);
    if (key !== "login" && !interactive) p.flags.set("workspace-id", context.workspaceId);
  }
  return selectedProfile({ ...context, selectedBy: explicit || slug || id ? "flag" : "RIGHTNOW_PROFILE",
    overridesProfile }, key, explicit);
}
