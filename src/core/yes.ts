import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface, type Interface } from "node:readline";
import { Writable } from "node:stream";
import { EXIT } from "./errors.ts";
import { still } from "./live.ts";

/**
 * One line typed at the terminal, on stdin, after `question` on stderr: yes only for y or yes. `enter`: an empty line is a yes
 * too, where the question says so ([Y/n]) and a yes commits to nothing. null is Ctrl-C at the question, which is no answer.
 */
export const answeredYes = (question: string, signal?: AbortSignal, enter = false, at?: Keyboard): Promise<boolean | null> =>
  answered(question, a => (enter && a.trim() === "") || /^\s*y(?:es)?\s*$/i.test(a), signal, at);
/** The same where only `words` are a yes. The question shows them, and they are new each time: an answer written before it is none. */
export const answeredWith = (question: string, words: string, signal?: AbortSignal): Promise<boolean | null> => answered(question, a => a.trim() === words, signal);

/** Where a question stands and its answer is typed. A test names its own. */
export interface Keyboard { input: NodeJS.ReadableStream; output: NodeJS.WritableStream }

async function answered(question: string, yes: (answer: string) => boolean, signal?: AbortSignal, { input, output }: Keyboard = { input: process.stdin, output: process.stderr }): Promise<boolean | null> {
  if (signal?.aborted) return null;
  return await alone(async () => {
    const rl = createInterface({ input, output, terminal: true });
    const close = () => rl.close();
    signal?.addEventListener("abort", close, { once: true });
    // A terminal that closed under the question gives no answer. The reader hands its error on, and one that nobody hears ends this program.
    input.on("error", close);
    rl.on("error", close);
    try {
      return await new Promise<boolean | null>((done) => {
        rl.on("SIGINT", () => {
          output.write("\n");
          done(null);
        });
        rl.on("close", () => done(signal?.aborted ? null : false));
        rl.question(question, (a) => done(yes(a)));
      });
    } finally {
      signal?.removeEventListener("abort", close);
      input.off("error", close);
      rl.close();
    }
  }, input);
}

/**
 * Who reads the keys, for each keyboard, the newest last. Two readers on one keyboard would both get every key, so only the
 * newest reads. The one before it rests until that one is done, and what was typed for one is never read by the next.
 */
interface Reader { open(): void; shut(): void }
const readers = new WeakMap<NodeJS.ReadableStream, Reader[]>();
function take(input: NodeJS.ReadableStream, me: Reader): () => void {
  const all = readers.get(input) ?? [];
  readers.set(input, all);
  all.at(-1)?.shut();
  all.push(me);
  me.open();
  return () => {
    const at = all.indexOf(me), reads = at === all.length - 1;
    if (at < 0) return;
    all.splice(at, 1);
    if (!reads) return;
    me.shut();
    all.at(-1)?.open();
  };
}

/**
 * A question with the keyboard and the bottom row for itself, whoever asks it and however it reads the answer. The keys that
 * were muted until then went to nobody, so none of them answers it. After it they are muted again and the line moves on.
 */
export async function alone<T>(ask: () => Promise<T>, input: NodeJS.ReadableStream = process.stdin): Promise<T> {
  const back = take(input, { open() { /* the question opens its own */ }, shut() { /* and closes it */ } });
  try { return await still(ask); } finally { back(); }
}

/** The keys without a word on the screen. `gone`: nothing can be typed any more, the input ended or its terminal closed. */
function muted(input: NodeJS.ReadableStream, heard: (rl: Interface) => void, gone: () => void): () => void {
  let rl: Interface | null = null;
  const me: Reader = {
    open() {
      const one = rl = createInterface({ input, output: new Writable({ write: (_chunk, _how, done) => done() }), terminal: true });
      input.on("error", gone);
      // The reader hands the error of a closed terminal on, and one that nobody hears would end this program under a run that works here.
      one.on("error", gone);
      one.on("close", () => { if (rl === one) gone(); });
      one.on("SIGTSTP", () => {
        // Work that goes on here has its own word for Ctrl-Z, and then this program does not sleep.
        if (process.listenerCount("SIGTSTP") > 0) return void process.emit("SIGTSTP", "SIGTSTP");
        me.shut();
        process.once("SIGCONT", () => { if (rl === null && readers.get(input)?.at(-1) === me && inFront()) me.open(); });
        process.kill(process.pid, "SIGTSTP");
      });
      heard(one);
    },
    shut() {
      const one = rl;
      rl = null;
      input.off("error", gone);
      one?.close();
    },
  };
  return take(input, me);
}

/**
 * A Ctrl-C that was read here as a key, handed on as the signal it stands for: whoever listens hears it once. The system ends a
 * program in which nobody listens, and so does this, with 130. The keys are given back first, and a line that moves clears itself as the program ends.
 */
function pressed(input: NodeJS.ReadableStream): void {
  if (process.emit("SIGINT", "SIGINT")) return;
  readers.get(input)?.at(-1)?.shut();
  process.exit(EXIT.stopped);
}

/** One line typed at the terminal, without the spaces around it. "" is Enter alone, or that nothing can be typed any more. null is Ctrl-C. */
export async function typedLine(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stderr): Promise<string | null> {
  const rl = createInterface({ input, output, terminal: true, prompt: "", historySize: 0 });
  try {
    return await new Promise<string | null>((done) => {
      rl.on("line", (said) => done(said.trim()));
      rl.on("SIGINT", () => { output.write("\n"); done(null); });
      rl.on("close", () => done(""));
    });
  } finally {
    rl.close();
  }
}

/**
 * Enter, while a line below draws itself: true for Enter, null for Ctrl-C, false where nothing can be typed any more. No key is
 * echoed, neither before Enter nor after it, since each one would break that line in two. The keys come back when `signal` ends.
 */
export async function quietEnter(signal: AbortSignal, input: NodeJS.ReadableStream = process.stdin, stop: () => void = () => pressed(input)): Promise<boolean | null> {
  if (signal.aborted) return null;
  return await new Promise<boolean | null>((done) => {
    let entered = false;
    const back = muted(input, rl => {
      rl.on("line", () => { entered = true; done(true); });
      // While the keys are read here no signal comes from them, so a Ctrl-C after Enter is handed on as one.
      rl.on("SIGINT", () => { if (entered) stop(); else done(null); });
    }, () => done(false));
    signal.addEventListener("abort", () => { back(); done(false); }, { once: true });
  });
}

/** Whether this program is the one that the terminal reads for. The system stops a program in the background that changes how keys are read. */
export function inFront(): boolean {
  if (process.platform === "win32") return true;
  try {
    // The group of this program beside the group in front. In the Linux file they follow the name, which ends at the last bracket.
    const [own, front] = process.platform === "linux"
      ? (f => [f[2], f[5]])(readFileSync("/proc/self/stat", "utf8").replace(/^[^]*\) /, "").split(" "))
      : spawnSync("/bin/ps", ["-o", "pgid=", "-o", "tpgid=", "-p", String(process.pid)], { encoding: "utf8", timeout: 2_000 }).stdout.trim().split(/\s+/);
    return own !== undefined && own === front;
  } catch {
    return false;
  }
}

/**
 * No key typed while a line draws itself is echoed, since each one would break that line in two. The call that comes back ends
 * it. Ctrl-C stops as ever, and Ctrl-Z gives the keys back before it puts the program to sleep. Nothing where nobody types here.
 */
export function quietKeys(input: NodeJS.ReadableStream = process.stdin, stop: () => void = () => pressed(input)): () => void {
  if (input === process.stdin && (process.stdin.isTTY !== true || !inFront())) return () => undefined;
  return muted(input, rl => void rl.on("SIGINT", stop), () => undefined);
}
