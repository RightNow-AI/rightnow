import { networkInterfaces, platform } from "node:os";
import { systemProgram } from "../core/programs.ts";
import type { Env } from "./session.ts";

/** Whether a page can open on this computer: asked by the sign-in itself, and by the one line said before it (core/human.ts). */

export type Which = (name: string) => string | null | undefined;
/** Windows' own programs, as a Linux inside it sees them. They are looked for there too where PATH does not name them. */
export const WINDOWS_FROM_WSL = "/mnt/c/Windows/System32";
/** The opener comes from the system's own folders alone (core/programs.ts). */
export const ofSystem = (env: Env, platform: string): Which => name => systemProgram(name, { env, platform, ...(platform === "linux" && inWsl(env) && { also: [WINDOWS_FROM_WSL] }) });

/** Whether this machine has no address but its own: a sandbox with no network. */
function onlyInternal(net: ReturnType<typeof networkInterfaces>): boolean {
  const all = Object.values(net).flat();
  return all.length > 0 && all.every((i) => i?.internal);
}

/**
 * Can a browser open here, for this sign-in? "open" or null, in the spec's order: the device flag, a CI run, SSH, a
 * sandbox or a machine with no real network address, WSL (before the Linux display rule), a Linux with no display or
 * no opener.
 */
export function browserHere(env: Env = process.env, plat: string = platform(), which: Which = ofSystem(env, plat), net: typeof networkInterfaces = networkInterfaces): "open" | null {
  if (env.RIGHTNOW_NO_BROWSER === "1") return null;
  const ci = env.CI?.trim().toLowerCase();
  if ((ci !== undefined && ci !== "" && ci !== "0" && ci !== "false") || env.GITHUB_ACTIONS === "true" || env.GITLAB_CI === "true" || env.BUILDKITE === "true") return null;
  if ((env.SSH_CONNECTION ?? "") !== "" || (env.SSH_CLIENT ?? "") !== "" || (env.SSH_TTY ?? "") !== "") return null;
  if (env.CODEX_SANDBOX !== undefined || env.CODEX_SANDBOX_NETWORK_DISABLED !== undefined) return null;
  if (onlyInternal(net())) return null;
  if (plat === "win32" || plat === "darwin") return "open";
  if (inWsl(env)) {
    // An opener that is here, the same that openerArgv takes. The real proof is the /ping self-test after the bind (startBrowser).
    return which("wslview") || (env.WSL_INTEROP !== undefined && which("rundll32.exe")) ? "open" : null;
  }
  if (env.DISPLAY === undefined && env.WAYLAND_DISPLAY === undefined) return null;
  if (which("xdg-open") === null) return null;
  return "open";
}

export function inWsl(env: Env): boolean {
  return env.WSL_DISTRO_NAME !== undefined || env.WSL_INTEROP !== undefined;
}
