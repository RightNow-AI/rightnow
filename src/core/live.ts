import { agentShell } from "./agent.ts";
import type { Io } from "./output.ts";
import { colourOn, marks, paintLines } from "./style.ts";

/**
 * The one line that moves while a person waits on a run in a terminal: a spinner frame and the time going by, drawn
 * again in place at the bottom of stderr (a carriage return and an erased line, as a kit's download is drawn), and
 * erased before any line that stays. It says nothing a command does not say elsewhere: the run page, each move and
 * the result print as before, and the line goes when the wait ends, however it ends (a return, an error, Ctrl-C or the
 * process's exit). No link is ever put in it: it is cut to the terminal's width, and a cut link would open the wrong page.
 *
 * It is drawn only where a person watches: stderr is a terminal, --json is off, TERM is not dumb, and the CLI is not in
 * a coding agent's shell or sandbox, whose terminal would keep every frame. Colour is not its gate: NO_COLOR keeps the
 * motion and drops the dim.
 */

/** Where the line is drawn: stderr itself by default, with no newline added, its width, and whether it is a terminal. */
export interface LiveTerminal {
  write(s: string): void;
  columns(): number | undefined;
  tty(): boolean;
}

// A terminal measures cells. Never leave half a grapheme on a narrow screen.
function clipFrame(line: string, columns: number): string {
  if (Bun.stringWidth(line) <= columns) return line;
  let fit = "";
  let room = columns;
  for (const { segment } of new Intl.Segmenter("en", { granularity: "grapheme" }).segment(line)) {
    room -= Bun.stringWidth(segment);
    if (room < 0) break;
    fit += segment;
  }
  return fit;
}

const STDERR: LiveTerminal = {
  write: (s) => {
    try {
      process.stderr.write(s);
    } catch {
      // a reader that went away: the frame is dropped
    }
  },
  columns: () => process.stderr.columns,
  tty: () => process.stderr.isTTY === true,
};

/** Calls `tick` every `ms` until the returned stop is called. The real one never keeps the process alive. */
export type Ticker = (tick: () => void, ms: number) => () => void;

const realTicker: Ticker = (tick, ms) => {
  const t = setInterval(tick, ms);
  t.unref?.();
  return () => clearInterval(t);
};

/** Four frames a second, as the reference CLI draws its spinners. */
export const FRAME_MS = 250;

/** Back to the start of the line and erase it: the line is drawn again where it is. Never a row up. */
const ERASE = "\r\u001b[2K";

/** The spinner's frames: dots where the terminal draws the check mark, else the plain line frames the old Windows console draws. */
const DOTS = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const LINE = ["|", "/", "-", "\\"];

/** Whether the line is drawn for `io`: a person's terminal on stderr, never an agent's. */
export function motionOn(io: Io, env: Record<string, string | undefined> = process.env, term: LiveTerminal = STDERR): boolean {
  return (
    !io.json &&
    io.tty?.err === true &&
    term.tty() &&
    env.TERM !== "dumb" &&
    !agentShell(env) &&
    env.CODEX_SANDBOX === undefined &&
    env.CODEX_SANDBOX_NETWORK_DISABLED === undefined
  );
}

export interface LiveLine {
  /** Whether the line is drawn at all. When false every call does nothing. */
  readonly on: boolean;
  /** What the line says, asked again at each frame: `frame` is the spinner's character for that frame. null: no line. */
  set(text: ((frame: string) => string) | null): void;
  /** Erase the line, so a line that stays can be printed where it was. draw() puts it back below that line. */
  clear(): void;
  /** Draw the line now. */
  draw(): void;
  /** Erase the line and stop drawing it, for good. */
  stop(): void;
}

const OFF: LiveLine = { on: false, set() {}, clear() {}, draw() {}, stop() {} };

/**
 * The live line for `io`, ticking every FRAME_MS. A line that names the person's step (it starts with the person's
 * mark) is painted as theirs, any other is dim. Cut to one character under the terminal's width, so it never wraps:
 * a wrapped line would leave its first row behind on every frame.
 */
export function liveLine(io: Io, o: { env?: Record<string, string | undefined>; platform?: string; term?: LiveTerminal; ticker?: Ticker } = {}): LiveLine {
  const env = o.env ?? process.env;
  const term = o.term ?? STDERR;
  if (!motionOn(io, env, term)) return OFF;
  const m = marks(env, o.platform ?? process.platform);
  const frames = m.done === "✓" ? DOTS : LINE;
  const colour = colourOn(true, env);
  const paint = (s: string): string => (!colour ? s : s.trimStart().startsWith(`${m.wait} `) ? paintLines(s, true, m) : `\u001b[2m${s}\u001b[0m`);
  let text: ((frame: string) => string) | null = null;
  let frame = 0;
  let drawn = false;
  let prior = "";
  let stopped = false;
  const clear = (): void => {
    if (!drawn) return;
    term.write(ERASE);
    drawn = false;
    prior = "";
  };
  const draw = (): void => {
    if (stopped || text === null) return;
    const plain = text(frames[frame % frames.length]!).replace(/[\r\n]+/g, " ");
    const width = term.columns();
    if (width !== undefined && width < 2) return clear();
    const fit = width === undefined ? plain : clipFrame(plain, width - 1);
    if (drawn && prior === fit) return;
    prior = fit;
    term.write(`${ERASE}${paint(fit)}`);
    drawn = true;
  };
  const stopTicker = (o.ticker ?? realTicker)(() => {
    frame++;
    draw();
  }, FRAME_MS);
  // A process that ends while the line is up (an exit from anywhere) leaves no half line behind its last output.
  const atExit = (): void => clear();
  process.once("exit", atExit);
  return {
    on: true,
    set(t) {
      text = t;
      if (t === null) clear();
      else draw();
    },
    clear,
    draw,
    stop() {
      if (stopped) return;
      clear();
      stopped = true;
      stopTicker();
      process.off("exit", atExit);
    },
  };
}
