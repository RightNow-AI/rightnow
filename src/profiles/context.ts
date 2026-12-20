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
}

const profiles = new AsyncLocalStorage<ProfileContext | undefined>();

export function activeProfile(): ProfileContext | undefined {
  return profiles.getStore();
}

export function withProfile<T>(profile: ProfileContext | undefined, action: () => T): T {
  return profiles.run(profile, action);
}
