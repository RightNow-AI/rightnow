import { existsSync } from "node:fs";

/**
 * True when this CLI runs inside a coding agent's shell, so every command answers as if --json were given (main.ts).
 * A person who wants the human text instead passes --human.
 *
 * The variables are read, never printed or returned: what leaves a customer's machine is numbers and closed words
 * (AGENTS.md line 3), and the shell's environment is not ours to hand on. The length bound keeps a huge or hostile
 * value from being read as signal without any of it being kept.
 */
export function agentShell(env: Record<string, string | undefined> = process.env): boolean {
  if (env.CLAUDECODE === "1") return true;
  const aiAgent = env.AI_AGENT;
  return typeof aiAgent === "string" && aiAgent.length > 0 && aiAgent.length <= 200;
}

/**
 * The coding agent this CLI runs inside, as the closed label a sign-in sends as a claim when the person gives no
 * --label: "Claude Code", "Cursor", "VS Code" or "Codex", each read from that host's own variable, or null. A claim only:
 * any program can set these, so the approval page shows it as what the terminal says it is.
 */
export function hostLabel(env: Record<string, string | undefined> = process.env): string | null {
  if (env.CLAUDECODE === "1") return "Claude Code";
  if (env.CODEX_SANDBOX !== undefined || env.CODEX_SANDBOX_NETWORK_DISABLED !== undefined) return "Codex";
  if (typeof env.CURSOR_TRACE_ID === "string" && env.CURSOR_TRACE_ID !== "") return "Cursor";
  if (env.TERM_PROGRAM === "vscode") return "VS Code";
  return null;
}

/**
 * The coding agent this CLI runs inside, read only from that agent's own variable: CLAUDECODE=1 (Claude Code) or Codex's
 * sandbox. Never an editor's terminal (TERM_PROGRAM, CURSOR_TRACE_ID): a person types there into whatever agent they use,
 * and Cursor reads Claude Code's skills too. null otherwise. setup agent picks the skill's place by it.
 */
export function agentHost(env: Record<string, string | undefined> = process.env): "Claude Code" | "Codex" | null {
  if (env.CLAUDECODE === "1") return "Claude Code";
  if (env.CODEX_SANDBOX !== undefined || env.CODEX_SANDBOX_NETWORK_DISABLED !== undefined) return "Codex";
  return null;
}

/** The device files a GPU's driver makes: NVIDIA's control device, AMD's compute device, and WSL2's GPU paravirtualization device. */
const GPU_DEVICES = ["/dev/nvidiactl", "/dev/kfd", "/dev/dxg"] as const;

/**
 * Whether this machine can serve a kit: Linux, with an NVIDIA or AMD GPU driver loaded (its device file is there; WSL2
 * with an NVIDIA GPU has /dev/dxg). Read from the file system only, at once, with no program run and nothing kept or
 * sent. A run whose kit is ready names its pull on such a machine, and anywhere else the deploy for the Linux machine
 * with the GPUs (remote.ts pullNext).
 */
export function servesKits(platform: string = process.platform, exists: (path: string) => boolean = existsSync): boolean {
  return platform === "linux" && GPU_DEVICES.some((p) => exists(p));
}
