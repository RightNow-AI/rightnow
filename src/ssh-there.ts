import { statSync } from "node:fs";
import { win32 } from "node:path";
import { inCi } from "./auth/login.ts";
import { childEnv } from "./core/child.ts";
import { EXIT, type ExitName } from "./core/errors.ts";
import { awayLine, awayStep, folded, shellQuote, type Io, type Next, type Result } from "./core/output.ts";
import { LENT_GET, linesThere } from "./core/packages.ts";
import { systemProgram, windowsFolder } from "./core/programs.ts";
import { questionLine, type Keyboard } from "./core/yes.ts";

/**
 * From this computer to the one with the GPU, by one question. The GPU mostly stands in another computer that a person reaches
 * with ssh. So where no run starts on this system, they are asked for the name they use there, and the system's own ssh runs
 * the very line that they typed. Its keys, settings and questions are theirs, and so is the terminal while it runs.
 *
 * The name goes to ssh and to this screen, and nowhere else: into no file, no log and no answer that a program reads.
 */
type Env = Record<string, string | undefined>;

export interface There {
  /** The system's own ssh, as the first words of a line. Null: this computer has none. */
  ssh?: (env: Env) => readonly string[] | null;
  /** The keyboard. "" is Enter, null is Ctrl-C, and a closed terminal is undefined. */
  ask?: (question: string, signal?: AbortSignal) => Promise<string | null | undefined>;
  /** Where the question is asked, for a test alone. */
  keyboard?: Keyboard;
}

/** Another computer can do what this system cannot. A GPU or a setting that is in the way here has words of its own. */
const SYSTEMS: readonly unknown[] = ["system_not_open", "wsl_not_open", "processor_not_open"];
export const systemShut = (reason: unknown): boolean => SYSTEMS.includes(reason);
/** Beside the look for a person: no program reads this answer, and no build machine waits for a key. */
export const asksThere = (io: Io, env: Env): boolean => io.entry === "shell" && !io.json && !inCi(env);

export const WHICH = "Which computer has your GPU? Type the name you use for it with ssh. rightnow is installed there if it is missing. Enter stops:";
export const NAME_FORM = "Type only the name that stands after ssh, such as gpu-box or me@gpu-box.";
/** The closed form of a name. No sign in it means anything to a shell, and no part of it can be read as an option of ssh. */
export const sshName = (name: string): boolean => /^[A-Za-z0-9._\-@:[\]%]{1,255}$/.test(name) && !/(?:^|@)-/.test(name);

/** Windows keeps its ssh in a folder of its own, which is not on every PATH. */
function systemSsh(env: Env): readonly string[] | null {
  if (process.platform === "win32") {
    const own = win32.join(windowsFolder(env), "System32", "OpenSSH", "ssh.exe");
    try { if (statSync(own).isFile()) return [own]; } catch { /* This Windows came without it. */ }
  }
  const found = systemProgram("ssh", { env });
  return found === null ? null : [found];
}

/**
 * What ssh starts there. The text never changes: the typed words stand behind it, each quoted, as the words of a program and
 * never as a part of the text. It holds no quote, no backslash and no exclamation mark, so every login shell hands it on whole.
 * The installer lays rightnow where another program has its name, so that place comes first.
 */
export const START_THERE = 'go() { for r in "$HOME/.local/share/rightnow-cli/bin/rightnow" "$(command -v rightnow 2>/dev/null)" "$HOME/.local/bin/rightnow"; do ' +
  `[ -x "$r" ] && exec "$r" "$@"; done; return 1; }; go "$@"; ${LENT_GET} && go "$@"; exit 1`;
/** Its words as a POSIX shell reads them, behind the program's own name. */
export const wordsThere = (line: Next): string[] => awayStep(line).argv.filter((w, i, all) => w !== "--json" || i !== all.length - 1).slice(1).map(shellQuote);
export const commandThere = (line: Next): string => ["sh", "-c", `'${START_THERE}'`, "rightnow", ...wordsThere(line)].join(" ");

/** The two lines to copy on that computer: the program first, then what was typed here. */
export const typedThere = (line: Next): string[] => ["On the computer with your GPU, run:", ...linesThere(...wordsThere(line))];
/** The same for a coding agent, in the data of its answer. */
export const agentThere = (line: Next): { resume: Next; install: string } => ({ resume: awayStep(line), install: LENT_GET });

/** Where files of this computer stand in the line. */
export const PATH_THERE = "PATH_THERE";
/** A line that names files of this computer cannot run on another one as it stands. */
export const FILES_FIRST = `This line names files on this computer. Copy them to the computer with your GPU first. In the line below, type their place there instead of ${PATH_THERE}.`;

/** What ssh ends with where the connection is the reason. Every other number is the end of what ran there. */
const LOST = 255;
/** While it runs, Ctrl-C belongs to the other side. Before the connection stands, it ends ssh alone, and this program says so. */
async function start(argv: readonly string[], io: Io, env: Env): Promise<number | null | undefined> {
  const held = { holds: io.holds, counts: io.counts };
  let pressed = false;
  const stays = () => { pressed = true; };
  process.on("SIGINT", stays);
  // Inside optimize a press is counted by this (main.ts ctrlC). None is counted now.
  io.holds = "";
  io.counts = () => false;
  try {
    // No windowsHide: it would give ssh a console of its own that nobody sees.
    const child = Bun.spawn([...argv], { env: childEnv(env), stdin: "inherit", stdout: "inherit", stderr: "inherit" }), end = () => child.kill();
    io.signal?.addEventListener("abort", end, { once: true });
    if (io.signal?.aborted) end();
    try { await child.exited; } finally { io.signal?.removeEventListener("abort", end); }
    // A press reaches this program only while no connection stands, for ssh hands every key over once one does. So it is what ended
    // ssh, whose own number says nothing then: on Windows it is 0, as if the line had run.
    return child.signalCode || pressed ? null : child.exitCode;
  } catch {
    // The system's own words could hold the line, and the name in it.
    return undefined;
  } finally {
    process.off("SIGINT", stays);
    io.holds = held.holds;
    io.counts = held.counts;
  }
}

const ended = (code: number | null, name: string): { text: string; exit?: ExitName } =>
  code === 0 ? { text: `It ran on ${name}.` } :
  code === null ? { text: `The connection to ${name} was stopped here.`, exit: "stopped" } :
  code === LOST ? { text: `The connection to ${name} did not come up, or it was ended. If it did not come up, try ssh ${name} by itself first.`, exit: "network" } :
  { text: `It ended on ${name}. What it said stands above.`, exit: (Object.keys(EXIT) as ExitName[]).find(k => EXIT[k] === code) ?? "failed" };

/**
 * The keyboard for the questions here, which ssh reads next. When its line mode comes back while this program still reads, Windows
 * begins a read that only Enter ends, and ssh would lose the first line that is typed for it: a password, or the yes to a new
 * computer. So that mode comes back once, by `back`, after the last question and while nothing reads.
 */
function keysFor({ input, output }: Keyboard): { at: Keyboard; back: () => void } {
  const keys = input as NodeJS.ReadStream;
  let raw = false;
  const mode = (on: boolean) => { if (on && !raw) { keys.setRawMode?.(true); raw = true; } return keys; };
  const held = new Proxy(keys, { get(on, name) {
    const found: unknown = Reflect.get(on, name, on);
    return name === "setRawMode" && found ? mode : typeof found === "function" ? found.bind(on) : found;
  } });
  return { at: { input: held, output }, back() {
    if (!raw) return;
    raw = false;
    keys.pause();
    try { keys.setRawMode?.(false); } catch { /* The terminal is gone. */ }
  } };
}

/**
 * The question, and the same line on that computer. Null: there is no ssh here, or they pressed Enter, so the caller says what
 * it says without it.
 */
export async function runThere(command: string, line: Next, io: Io, env: Env, d: There = {}): Promise<Result | null> {
  const ssh = (d.ssh ?? systemSsh)(env);
  if (ssh === null) return null;
  const keys = d.ask ? null : keysFor(d.keyboard ?? { input: process.stdin, output: process.stderr });
  const ask = d.ask ?? ((question: string, signal?: AbortSignal) => questionLine(question, signal, keys!.at));
  let name: string | undefined;
  try {
    for (;;) {
      const answer = await ask(`${folded(WHICH, io.tty?.errColumns)} `, io.signal);
      if (answer === null) return { command, data: { started: false }, text: "Nothing was started.", exit: "stopped" };
      name = answer?.trim();
      if (!name) return null;
      if (sshName(name)) break;
      io.err(NAME_FORM);
    }
  } finally { keys?.back(); }
  io.err(`Next: ssh to ${name}. It installs rightnow there if it is missing and runs: ${awayLine(line)}`);
  const code = await start([...ssh, "-t", "--", name, commandThere(line)], io, env);
  // It was there a moment ago and did not start, so it is as if this computer had none.
  return code === undefined ? null : { command, data: { went: "to_another_computer" }, ...ended(code, name) };
}
