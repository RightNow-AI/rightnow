import { AsyncLocalStorage } from "node:async_hooks";

/** Valid only for this invocation and its asynchronous work. The local name
 * and environment label are deliberately absent from the runtime context. */
export interface ProfileContext {
  /** The collection and profile hashes, independent of the path spelling. */
  readonly storeNamespace: string;
  readonly configDir: string;
  readonly cacheDir: string;
  readonly kitDir: string;
  readonly workspace: string;
  readonly workspaceId: string;
  readonly tokenOverride: boolean;
  readonly selectedBy?: "flag" | "RIGHTNOW_PROFILE";
  readonly overridesProfile?: boolean;
}

export interface WorkspaceChoice {
  source: "flag" | "RIGHTNOW_PROFILE" | "RIGHTNOW_TOKEN" | "saved" | "resume";
  id?: string;
  slug?: string;
  overrides?: "RIGHTNOW_PROFILE";
}

/** The commands that take --profile, so a line for one of them can name it. */
export const TAKES_PROFILE: ReadonlySet<string> = new Set(["login", "whoami", "logout", "catalog", "check", "runs", "run", "logs", "optimize", "place", "prepare", "connect", "models", "stop", "deploy", "kit pull"]);

/** A recording or a file list needs a signed workspace check even for its preview. */
export function localPreview(command: string, has: (flag: string) => boolean): boolean {
  return command === "check" && has("dry-run") && !["call", "models", "made-from"].some(has);
}

const profiles = new AsyncLocalStorage<{ profile?: ProfileContext; choice?: WorkspaceChoice }>();

export function activeProfile(): ProfileContext | undefined {
  return profiles.getStore()?.profile;
}

// A shell can repeat a name it was given. Keep it off the context and its
// serializable workspace choice, and never infer it from the workspace.
const typed = new WeakMap<ProfileContext, { command: string; name: string }>();

export function selectedProfile(profile: ProfileContext, command: string, explicit?: string): ProfileContext {
  if (explicit) typed.set(profile, { command, name: explicit });
  return Object.freeze(profile);
}

export function typedProfile(command?: string): string | undefined {
  const profile = activeProfile();
  const selection = profile && typed.get(profile);
  return command && selection?.command !== command ? undefined : selection?.name;
}

/** For the answer only. An observation never supplies the constraints of a request. */
export function noteWorkspace(id: string, slug?: string): void {
  const choice = profiles.getStore()?.choice;
  if (!choice) return;
  choice.id ??= id;
  if (slug && choice.id === id) choice.slug ??= slug;
}

export function withProfile<T>(profile: ProfileContext | undefined, action: () => T, choice?: WorkspaceChoice): T {
  return profiles.run({ profile, choice }, action);
}
