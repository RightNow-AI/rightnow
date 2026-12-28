import { existsSync, readFileSync } from "node:fs";

/**
 * What a coding agent sets in the commands that it runs: each one is told by its maker's own guide or read in its program.
 * A person's terminal can carry one of them too, as CLAUDECODE in an editor with that agent's extension, so in a terminal a
 * mark alone does not turn an answer to JSON (jsonByItself). CURSOR_TRACE_ID, VSCODE_PID and TERM_PROGRAM are an editor's,
 * for its person and its agent alike, so they are none of these. Nor is a name whose setter nobody here has seen.
 */
const AGENT_SHELL = ["AI_AGENT", "CLAUDECODE", "CODEX_SANDBOX", "CODEX_THREAD_ID", "COPILOT_AGENT_SESSION_ID", "COPILOT_CLI", "CURSOR_AGENT", "GEMINI_CLI", "OPENCODE"] as const;

/**
 * True when this CLI runs inside a coding agent's shell by any mark of one, in a terminal too. This is the strict reading:
 * whoever is marked here is no person for a yes. What a command answers in by itself is jsonByItself.
 *
 * The variables are read, never printed or returned: what leaves a customer's machine is numbers and closed words
 * (AGENTS.md line 3), and the shell's environment is not ours to hand on. The length bound keeps a huge or hostile
 * value from being read as signal without any of it being kept.
 */
export function agentShell(env: Record<string, string | undefined> = process.env): boolean {
  return AGENT_SHELL.some(name => {
    const value = env[name];
    if (name === "CLAUDECODE") return value === "1";
    // OpenCode marks everything it opens, the terminal that it gives its person too. That one has a mark of its own.
    if (name === "OPENCODE" && env.OPENCODE_TERMINAL !== undefined) return false;
    return typeof value === "string" && value.length > 0 && value.length <= 200;
  });
}

/** What Claude Code sets in the shell of a session alone. Its CLAUDECODE also stands in a person's terminal inside an editor. */
const SURE_AGENT = "CLAUDE_CODE_CHILD_SESSION";

/**
 * Whether every command here answers as if --json were given (main.ts). A mark alone also stands in the terminal that an
 * editor opens for its person, and a person's terminal is one on stdout, where an agent's shell mostly is a pipe. So a mark
 * counts where stdout is no terminal, and the surer mark everywhere. This decides how an answer looks and whom its words
 * address, never who may say yes. A person who gets JSON passes --human, and an agent that gets text passes --json.
 */
export function jsonByItself(env: Record<string, string | undefined> = process.env, terminal: boolean = process.stdout.isTTY === true): boolean {
  const sure = env[SURE_AGENT];
  return (typeof sure === "string" && sure.length > 0 && sure.length <= 200) || (!terminal && agentShell(env));
}

/**
 * Codex's own variables in the shell that it opens: its sandbox where that is on, and the number of the talk always. A person's own
 * terminal has neither. An empty number is nobody's.
 */
const inCodex = (env: Record<string, string | undefined>): boolean =>
  env.CODEX_SANDBOX !== undefined || env.CODEX_SANDBOX_NETWORK_DISABLED !== undefined || (env.CODEX_THREAD_ID ?? "") !== "";

/**
 * The coding agent this CLI runs inside, as the closed label a sign-in sends as a claim when the person gives no
 * --label: "Claude Code", "Cursor", "VS Code" or "Codex", each read from that host's own variable, or null. A claim only:
 * any program can set these, so the approval page shows it as what the terminal says it is.
 */
export function hostLabel(env: Record<string, string | undefined> = process.env): string | null {
  if (env.CLAUDECODE === "1") return "Claude Code";
  if (inCodex(env)) return "Codex";
  if (typeof env.CURSOR_TRACE_ID === "string" && env.CURSOR_TRACE_ID !== "") return "Cursor";
  if (env.TERM_PROGRAM === "vscode") return "VS Code";
  return null;
}

/**
 * The coding agent this CLI runs inside, read only from that agent's own variables: CLAUDECODE=1 (Claude Code) or Codex's
 * (inCodex). Never an editor's terminal (TERM_PROGRAM, CURSOR_TRACE_ID): a person types there into whatever agent they use,
 * and Cursor reads Claude Code's skills too. null otherwise. setup agent picks the skill's place by it.
 */
export function agentHost(env: Record<string, string | undefined> = process.env): "Claude Code" | "Codex" | null {
  if (env.CLAUDECODE === "1") return "Claude Code";
  if (inCodex(env)) return "Codex";
  return null;
}

/** What coding agents and editors leave in the shell that they open. Only whether one of these stands there is asked, never what it holds. */
const MARKS = ["AI_AGENT", "CLAUDECODE", "CLINE_ACTIVE", "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "CODEX_THREAD_ID", "COPILOT_AGENT_SESSION_ID", "COPILOT_CLI", "CURSOR_AGENT", "CURSOR_TRACE_ID", "GEMINI_CLI", "GOOSE_TERMINAL", "OPENCODE", "VSCODE_PID"] as const;
/** Every mark that this CLI knows. The two installers (scripts/install.sh, scripts/install.ps1) hold MARKS, so a name of AGENT_SHELL that they lack belongs in all three. */
const EVERY: readonly string[] = [...new Set<string>([...MARKS, ...AGENT_SHELL])];
/** Whether a coding agent or an editor opened this shell, by any mark of one, an empty one too. */
export const agentMarks = (env: Record<string, string | undefined>): boolean => env.TERM_PROGRAM === "vscode" || EVERY.some(name => env[name] !== undefined);
/** Those of them that an editor leaves in every terminal it opens, for its person and for its agent alike. Every other one is an agent's own. */
const EDITOR: readonly string[] = ["CURSOR_TRACE_ID", "VSCODE_PID"];
/** Whether an agent itself opened this shell, by a mark that no editor leaves for its person. */
export const agentsOwn = (env: Record<string, string | undefined>): boolean => EVERY.some(name => !EDITOR.includes(name) && env[name] !== undefined);

/**
 * Whether one of the programs above this one was opened by a coding agent or an editor. `env -u`, `script` and `sudo` take
 * the marks from the last shell alone, and they still stand in the ones above it. Only Linux tells it. A program that may
 * not be read here says nothing, and what is read is neither kept nor shown.
 */
export function agentAbove(read: (path: string) => string = path => readFileSync(path, "latin1"), parent: number = process.ppid, marks: typeof agentMarks = agentMarks): boolean {
  for (let pid = parent, steps = 0; pid > 1 && steps < 100; steps++) {
    try {
      const words = read(`/proc/${pid}/environ`).split("\0").map(l => l.split("="));
      if (marks(Object.fromEntries(words.map(([name, ...rest]) => [name, rest.join("=")])))) return true;
    } catch { /* A program of another account. */ }
    try {
      const stat = read(`/proc/${pid}/stat`);
      // The name of a program can hold a space and a bracket, so what follows is counted from the last one.
      pid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    } catch { return false; }
  }
  return false;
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
