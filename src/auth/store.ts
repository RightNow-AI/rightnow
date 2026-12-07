import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Where the CLI keeps its sign-in (the security rules):
 * - the tokens go to the OS keychain (macOS Keychain, Windows Credential Manager, libsecret on Linux) through Bun's
 *   built-in `Bun.secrets`;
 * - where there is no keychain (a headless GPU box), or RIGHTNOW_KEYCHAIN=off, they go to one file readable by this user
 *   only (0600 in a 0700 folder), written atomically;
 * - the file always holds the rest: the API address, the expiry and the workspace.
 * Tokens never go to stdout, a log or a command-line argument.
 */

export interface Credentials {
  api: string;
  access_token: string;
  refresh_token: string;
  expires_utc: string;
  workspace: { id: string; name: string };
}

export interface DevicePending {
  api: string;
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string | null;
  interval: number;
  expires_utc: string;
  /** The scope the code asks for (2.1.1); a code saved by an older CLI asks for the plain `optimizations`. */
  scope?: string;
  /**
   * Why this machine took the device flow: `--device` (device_flag), no browser here (no_browser), or the browser
   * flow could not start (fallback). On a machine with a browser no record, whatever its why (none: 2.2.x), holds the
   * browser back: the browser's own record replaces it, and it is shown again only when the browser cannot start.
   */
  why?: "device_flag" | "no_browser" | "fallback";
}

/** A sign-in waiting in the browser (RFC 8252 loopback with PKCE): the page's link, never the verifier. */
export interface BrowserPending {
  api: string;
  method: "browser";
  scope: string;
  link: string;
  /** The loopback port the listener holds (and its pid, so a watcher can tell a dead keeper). */
  port: number;
  pid: number;
  started_utc: string;
  expires_utc: string;
  /** A keeper's last word after the wait: what ended it. Cleared once the sign-in finishes or the record is stale. */
  outcome?: "access_denied" | "expired" | "failed";
}

export type Pending = DevicePending | BrowserPending;

type Env = Record<string, string | undefined>;

/** The keychain, as three calls. Tests pass their own; nothing else can. */
export interface Vault {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<unknown>;
}

const SERVICE = "rightnow-cli";

export function osVault(env: Env): Vault | null {
  if (env.RIGHTNOW_KEYCHAIN === "off" || typeof Bun === "undefined" || !Bun.secrets) return null;
  return {
    get: (name) => Bun.secrets.get({ service: SERVICE, name }),
    set: (name, value) => Bun.secrets.set({ service: SERVICE, name, value }),
    delete: (name) => Bun.secrets.delete({ service: SERVICE, name }),
  };
}

export function configDir(env: Env = process.env): string {
  if (env.RIGHTNOW_CONFIG_DIR) return env.RIGHTNOW_CONFIG_DIR;
  if (process.platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "rightnow");
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "rightnow");
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") chmodSync(dir, 0o700);
}

function writePrivate(path: string, value: unknown): void {
  ensureDir(join(path, ".."));
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

function readPrivate<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  if (process.platform !== "win32" && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600); // close it before use
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

interface Saved extends Omit<Credentials, "access_token" | "refresh_token"> {
  keychain: boolean;
  access_token?: string;
  refresh_token?: string;
}

const credentialsPath = (env: Env) => join(configDir(env), "credentials.json");
const pendingPath = (env: Env) => join(configDir(env), "pending-sign-in.json");

export const store = {
  credentialsPath,
  pendingPath,
  /** Where the tokens of the current sign-in live: "keychain", "file" or null. */
  where(env: Env = process.env): "keychain" | "file" | null {
    const s = readPrivate<Saved>(credentialsPath(env));
    return s ? (s.keychain ? "keychain" : "file") : null;
  },
  async read(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Credentials | null> {
    const s = readPrivate<Saved>(credentialsPath(env));
    if (!s || typeof s.api !== "string") return null;
    let tokens: { access_token?: unknown; refresh_token?: unknown } = s;
    if (s.keychain) {
      if (!vault) return null;
      try {
        tokens = JSON.parse((await vault.get(s.api)) ?? "null") ?? {};
      } catch {
        return null;
      }
    }
    if (typeof tokens.access_token !== "string" || typeof tokens.refresh_token !== "string") return null;
    return { api: s.api, access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_utc: s.expires_utc, workspace: s.workspace };
  },
  async write(c: Credentials, env: Env = process.env, vault: Vault | null = osVault(env)): Promise<"keychain" | "file"> {
    const meta = { api: c.api, expires_utc: c.expires_utc, workspace: c.workspace };
    if (vault) {
      try {
        await vault.set(c.api, JSON.stringify({ access_token: c.access_token, refresh_token: c.refresh_token }));
        writePrivate(credentialsPath(env), { ...meta, keychain: true });
        return "keychain";
      } catch {
        // no keychain here (a headless box): the private file below
      }
    }
    writePrivate(credentialsPath(env), { ...meta, keychain: false, access_token: c.access_token, refresh_token: c.refresh_token });
    return "file";
  },
  /** Sign out here: the saved sign-in and any sign-in still waiting. */
  async clear(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<void> {
    await store.clearCredentials(env, vault);
    rmSync(pendingPath(env), { force: true });
  },
  /** The saved sign-in only (its keychain entry and its file). A sign-in waiting in a browser or on a code stays. */
  async clearCredentials(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<void> {
    const s = readPrivate<Saved>(credentialsPath(env));
    if (s?.keychain && vault && typeof s.api === "string") {
      try {
        await vault.delete(s.api);
      } catch {
        // nothing saved there
      }
    }
    rmSync(credentialsPath(env), { force: true });
  },
  readPending(env: Env = process.env): Pending | null {
    return readPrivate<Pending>(pendingPath(env));
  },
  writePending(p: Pending, env: Env = process.env): void {
    writePrivate(pendingPath(env), p);
  },
  clearPending(env: Env = process.env): void {
    rmSync(pendingPath(env), { force: true });
  },
};
