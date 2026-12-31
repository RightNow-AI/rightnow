import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface, type Interface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import { emptied } from "../own/road.ts";
import { EXIT } from "./errors.ts";
import { atOnce, still } from "./live.ts";
import { reached } from "./stderr.ts";

/**
 * One line typed at the terminal, on stdin, after `question` on stderr: yes only for y or yes. `enter`: an empty line is a yes
 * too, where the question says so ([Y/n]) and a yes commits to nothing. null is Ctrl-C at the question, which is no answer.
 */
export const answeredYes = (question: string, signal?: AbortSignal, enter = false, at?: Keyboard, press?: QuestionPress): Promise<boolean | null> =>
  answered(question, a => (enter && a.trim() === "") || YES(a), signal, at, press);
const YES = (a: string): boolean => /^\s*y(?:es)?\s*$/i.test(a);
/** Nobody reads a question in this time. A yes that comes sooner was meant for something else. */
const READING_MS = 1_500;
export const TOO_SOON = "That yes came before the question could be read, so it does not count.\nTake a moment, then answer again.";
/** The same for a yes that lends this computer or orders something: it counts once the question could be read. One before that is not taken, and the question stands again. Every other answer counts at once. */
export async function answeredYesRead(question: string, signal?: AbortSignal, at?: Keyboard, press?: QuestionPress, now: () => number = () => performance.now()): Promise<boolean | null> {
  for (;;) {
    let stood = Infinity;
    const answer = await answered(question, YES, signal, at, press, () => { stood = now(); });
    if (answer !== true || now() - stood >= READING_MS) return answer;
    (at?.output ?? process.stderr).write(`${TOO_SOON}\n`);
  }
}
/** The same where only `words` are a yes. The question shows them, and they are new each time: an answer written before it is none. */
export const answeredWith = (question: string, words: string, signal?: AbortSignal): Promise<boolean | null> => answered(question, a => a.trim() === words, signal);

/** Where a question stands and its answer is typed. A test names its own. */
export interface Keyboard { input: NodeJS.ReadableStream; output: NodeJS.WritableStream }

interface QuestionPress { counts(): boolean; paid(): boolean; answered(): void; gone(): void }
async function answered(question: string, yes: (answer: string) => boolean, signal?: AbortSignal, at?: Keyboard, press?: QuestionPress, stands?: () => void): Promise<boolean | null> {
  const answer = await questionLine(question, signal, at, press, stands);
  return answer === null ? null : answer !== undefined && yes(answer);
}

/** For a reader that shows its question once more. `show`: from here on no key counts until those words stand too. `stands`: they do. */
export interface Again { show(): void; stands(): boolean }
/** Draw the question straight away, with the keyboard to itself. Only pass keys to its reader once
 * every write, including the last prompt, has finished. A partial line typed earlier stays outside too. */
export async function afterQuestion<T>(ask: (keys: NodeJS.ReadableStream, again: Again) => Promise<T>, signal?: AbortSignal,
  { input, output }: Keyboard = { input: process.stdin, output: process.stderr }, press?: QuestionPress, stands?: () => void): Promise<T | null | undefined> {
  if (signal?.aborted) return null;
  return await alone(async () => {
    const tty = input as NodeJS.ReadStream, keys = new PassThrough();
    const ended = Promise.withResolvers<null | undefined>();
    let ready = false, raw = false, gone = false, plain = false, told = false, shown = 0;
    const stop = () => ended.resolve(null), closed = () => { gone = true; ended.resolve(undefined); };
    // Ending a stream can close its reader after the next question already owns the terminal.
    const mode = (on: boolean) => {
      if (raw === on) return;
      try { tty.setRawMode?.(on); raw = on; } catch { closed(); }
    };
    const forward = (data: Buffer) => { if (ready) keys.write(data); };
    signal?.addEventListener("abort", stop, { once: true });
    input.on("error", closed).on("end", closed).on("close", closed);
    output.on("error", closed).on("close", closed);
    try {
      if (!input.readable || !output.writable) return;
      // The lend and its card can already be above the place for the answer.
      if (output === process.stderr && !await Promise.race([reached(), ended.promise])) return signal?.aborted ? null : undefined;
      if (tty.isTTY) {
        const before = await emptied(closed, signal, tty, press);
        if (before !== "ready") return before === "closed" ? undefined : null;
        Object.assign(keys, { setRawMode: mode });
      }
      if (signal?.aborted) return null;
      if (gone) return;
      input.on("data", forward);
      input.resume();
      input.read();
      const show = () => {
        const mine = ++shown;
        ready = false;
        if (plain) mode(true);
        const visible = (ok: boolean) => {
          if (mine !== shown) return;
          if (plain) mode(false);
          if (!ok) return closed();
          ready = true;
          if (!told) stands?.();
          told = true;
        };
        if (output === process.stderr) void reached().then(visible);
        else if (output instanceof Writable && output.writableLength === 0) visible(!output.errored);
        else output.write("", error => visible(!error));
      };
      let answer!: Promise<T>;
      atOnce(() => { answer = ask(keys, { show, stands: () => ready }); });
      // Even a plain numbered menu must discard a partial line while its last write waits.
      plain = tty.isTTY === true && !raw;
      show();
      return await Promise.race([answer, ended.promise]);
    } finally {
      shown = NaN;
      signal?.removeEventListener("abort", stop);
      input.off("data", forward).off("error", closed).off("end", closed).off("close", closed);
      output.off("error", closed).off("close", closed);
      input.pause();
      mode(false);
      keys.end();
    }
  }, input);
}

/** An empty line is Enter. Ctrl-C or cancellation is null. A closed terminal is neither. */
/** `stands`: every word of it has reached the terminal, and from here on an answer is taken. */
export async function questionLine(question: string, signal?: AbortSignal, at?: Keyboard, press?: QuestionPress, stands?: () => void): Promise<string | null | undefined> {
  const output = at?.output ?? process.stderr;
  const answer = await afterQuestion((input, again) => new Promise<string | null | undefined>(done => {
    const line = createInterface({ input, output, terminal: true, historySize: 0 });
    line.on("error", () => line.close());
    line.on("close", () => done(undefined));
    line.on("SIGINT", () => {
      output.write("\n");
      if (press?.counts() ?? true) { done(null); line.close(); return; }
      // One press warns during a paid run. Discard any part of the answer and ask again.
      for (const name of ["e", "u"]) line.write(null as unknown as string, { ctrl: true, name });
      line.prompt();
      again.show();
    });
    const asks = () => line.question(question, value => {
      // It came in one piece with that Ctrl-C, before the question stood again.
      if (!again.stands()) { asks(); return again.show(); }
      done(value);
      line.close();
    });
    asks();
  }), signal, at, press, stands);
  if (!signal?.aborted) {
    if (answer === undefined) press?.gone();
    else if (answer !== null) press?.answered();
  }
  return signal?.aborted ? null : answer;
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
 * `stands`: the words that say what Enter does are on the screen. Before that no Enter counts, and Ctrl-C does.
 */
export async function quietEnter(signal: AbortSignal, input: NodeJS.ReadableStream = process.stdin, stop: () => void = () => pressed(input), stands: Promise<boolean> = reached()): Promise<boolean | null> {
  if (signal.aborted) return null;
  let shown = false;
  void stands.then(ok => { shown = ok; });
  return await new Promise<boolean | null>((done) => {
    let entered = false;
    const back = muted(input, rl => {
      rl.on("line", () => { if (shown) { entered = true; done(true); } });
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
