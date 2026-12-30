import { agentsOwn } from "./agent.ts";
import type { Io } from "./output.ts";
import { colourOn, marks, paintLines, quietOn } from "./style.ts";

/**
 * The one line that moves while a person waits on a run in a terminal: a spinner frame and the time going by, drawn
 * again in place at the bottom of stderr (a carriage return and an erased line, as a kit's download is drawn), and
 * erased before any line that stays. It says nothing a command does not say elsewhere: the run page, each move and
 * the result print as before, and the line goes when the wait ends, however it ends (a return, an error, Ctrl-C or the
 * process's exit). No link is ever put in it: it is cut to the terminal's width, and a cut link would open the wrong page.
 *
 * It is drawn only where a person watches: stderr is a terminal, --json is off, TERM is not dumb, and no coding agent
 * opened this shell or sandbox, whose terminal would keep every frame. Colour is not its gate: NO_COLOR keeps the
 * motion and drops the dim.
 *
 * A window has one bottom row. Where two halves of one command each have such a line (a run that is followed while a piece of
 * it works on this very computer), the newest one that says something is drawn and the others wait. Whoever prints a line that
 * stays and has no moving line of its own prints it through beside(), and a question has the row for itself (still()).
 */

/** Where the line is drawn: stderr itself by default, with no newline added, its width, and whether it is a terminal. */
export interface LiveTerminal {
  write(s: string): void;
  columns(): number | undefined;
  /** How many lines it shows, for what is taller than one (pick.ts). */
  rows?(): number | undefined;
  tty(): boolean;
}

// A terminal measures cells. Never leave half a grapheme on a narrow screen.
export function clipFrame(line: string, columns: number): string {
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

export const STDERR: LiveTerminal = {
  write: (s) => {
    try {
      process.stderr.write(s);
    } catch {
      // a reader that went away: the frame is dropped
    }
  },
  columns: () => process.stderr.columns,
  rows: () => process.stderr.rows,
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

/** Back to the start of the line and erase it: the line is drawn again where it is. */
const ERASE = "\r\u001b[2K";
/** These cut a row that no longer fits in place of folding it. Going a row up there would erase a line that stays. */
const cutsRows = (env: Record<string, string | undefined>): boolean => !!env.XTERM_VERSION || !!env.STY || /^rxvt/.test(env.TERM ?? "");
/** The same for a line of `cells`. A window that became narrower since has folded it, so its first rows are erased too. */
function eraseOf(cells: number, columns: number | undefined, folds: boolean): string {
  const rows = folds && columns !== undefined && columns > 1 ? Math.ceil(cells / columns) : 1;
  return rows > 1 ? `\r\u001b[${rows - 1}A\u001b[J` : ERASE;
}

/** The spinner's frames: dots where the terminal draws the check mark, else the plain line frames the old Windows console draws. */
const DOTS = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const LINE = ["|", "/", "-", "\\"];

/** Whether the line is drawn for `io`: a person's terminal on stderr, never an agent's. */
export function motionOn(io: Io, env: Record<string, string | undefined> = process.env, term: LiveTerminal = STDERR): boolean {
  return (
    !io.json &&
    !quietOn(env) &&
    io.tty?.err === true &&
    term.tty() &&
    env.TERM !== "dumb" &&
    !agentsOwn(env)
  );
}

export interface LiveLine {
  /** Whether the line is drawn at all. When false every call does nothing. */
  readonly on: boolean;
  /**
   * What the line says, asked again at each frame: `frame` is the spinner's character for that frame. null: no line. `end`
   * stands behind it and is never cut, whatever the width is: what Ctrl-C does now has to be read whole. "" says nothing.
   */
  set(text: ((frame: string) => string) | null, end?: () => string): void;
  /** Erase the line, so a line that stays can be printed where it was. draw() puts it back below that line. */
  clear(): void;
  /** Draw the line now. */
  draw(): void;
  /** Erase the line and stop drawing it, for good. */
  stop(): void;
}

const OFF: LiveLine = { on: false, set() {}, clear() {}, draw() {}, stop() {} };

/** Every line that is not stopped, the newest last, with the terminal that it is drawn on. */
const lines: { term: LiveTerminal; says(): boolean; clear(): void; draw(): void }[] = [];
const top = (term: LiveTerminal) => lines.findLast(l => l.term === term && l.says());
/** The questions that are open on a terminal, and what was to be printed there meanwhile. */
const questions = new Map<LiveTerminal, { open: number; waits: (() => void)[] }>();
/** What is printed at once goes on at once, also through a printer that lets its own lines wait: a question comes to the screen that way. */
let atOnceNow = 0;

/** A line that stays, from whoever has no moving line of its own: what moves is erased first and stands below it again. While a question is open it waits for the answer. */
export function beside(print: () => void, term: LiveTerminal = STDERR): void {
  const asked = questions.get(term);
  if (asked && atOnceNow === 0) return void asked.waits.push(print);
  const up = top(term);
  up?.clear();
  print();
  up?.draw();
}
/** The same at once, also while a question is open: for what cannot wait for its answer. */
export function atOnce(print: () => void, term: LiveTerminal = STDERR): void {
  const up = top(term);
  up?.clear();
  atOnceNow++;
  try { print(); } finally { atOnceNow--; }
  up?.draw();
}

/** Whether a line moves on that terminal now. While a question stands there none does. */
export const moves = (term: LiveTerminal = STDERR): boolean => !questions.has(term) && top(term) !== undefined;

/** While `does` goes on nothing moves on that terminal and no other line is printed into it: a question stands there. */
export async function still<T>(does: () => Promise<T>, term: LiveTerminal = STDERR): Promise<T> {
  const asked = questions.get(term) ?? { open: 0, waits: [] };
  questions.set(term, asked);
  asked.open++;
  top(term)?.clear();
  try {
    return await does();
  } finally {
    if (--asked.open === 0) {
      questions.delete(term);
      for (const print of asked.waits) print();
      top(term)?.draw();
    }
  }
}

/** The last part of a line, with the two spaces or more that part it from what stands before it: its time, or some words that end in one ("no change for 12 min"). */
const LAST = /(?<=\S) {2,}(?:\S(?:\S| (?! )){0,13}|\S(?:\S| (?! )){0,37} \d+ (?:s|min|h))$/;
/**
 * A line in `columns`. Its last part stands whole or not at all, because half of a time is another time. `keeps`: a time by
 * itself stays, and what it is the time of gives way, down to 8 columns. Words that end in a time go before anything else.
 */
function whole(line: string, columns: number, keeps: boolean): string {
  const last = Bun.stringWidth(line) <= columns ? undefined : LAST.exec(line)?.[0];
  if (last === undefined) return clipFrame(line, columns);
  const rest = line.slice(0, line.length - last.length), name = columns - Bun.stringWidth(last);
  return keeps && /^ +\d/.test(last) && name >= 8 ? whole(rest, name, keeps) + last : whole(rest, columns, keeps);
}
/** `end` whole, then the time, and as much of the rest as the width leaves. A terminal too narrow for more shows the end alone. */
function fitted(line: string, end: string, columns: number | undefined): string {
  if (columns === undefined) return end === "" ? line : `${line}   ${end}`;
  if (end === "") return whole(line, columns, false);
  const behind = `   ${end}`, room = columns - Bun.stringWidth(behind);
  return room < 8 ? clipFrame(end, columns) : whole(line, room, true) + behind;
}

/**
 * The live line for `io`, ticking every FRAME_MS. A line that names the person's step (it starts with the person's
 * mark) is painted as theirs, any other is dim. Cut to one character under the terminal's width, so it never wraps:
 * a wrapped line would leave its first row behind on every frame. A window made narrower folds the line that stands in it:
 * the next frame erases all of its rows.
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
  let end: (() => string) | undefined;
  let frame = 0;
  let drawn = false;
  let prior = "";
  let stopped = false;
  const folds = !cutsRows(env), erase = (): string => eraseOf(drawn ? Bun.stringWidth(prior) : 0, term.columns(), folds);
  const clear = (): void => {
    if (!drawn) return;
    term.write(erase());
    drawn = false;
    prior = "";
  };
  const draw = (): void => {
    if (stopped || text === null || questions.has(term) || top(term) !== me) return;
    const oneLine = (x: string): string => x.replace(/[\r\n]+/g, " ");
    const width = term.columns();
    if (width !== undefined && width < 2) return clear();
    const fit = fitted(oneLine(text(frames[frame % frames.length]!)), oneLine(end?.() ?? ""), width === undefined ? undefined : width - 1);
    if (drawn && prior === fit) return;
    const before = erase();
    prior = fit;
    term.write(`${before}${paint(fit)}`);
    drawn = true;
  };
  const me = { term, says: () => text !== null, clear, draw };
  lines.push(me);
  const stopTicker = (o.ticker ?? realTicker)(() => {
    frame++;
    // A line that cannot be drawn is no fault of what goes on behind it.
    try { draw(); } catch { /* the next one may */ }
  }, FRAME_MS);
  // A process that ends while the line is up (an exit from anywhere) leaves no half line behind its last output.
  const atExit = (): void => clear();
  process.once("exit", atExit);
  return {
    on: true,
    set(t, e) {
      text = t;
      end = e;
      if (t === null) {
        clear();
        top(term)?.draw();
        return;
      }
      if (top(term) === me) for (const other of lines) if (other !== me && other.term === term) other.clear();
      draw();
    },
    clear,
    draw,
    stop() {
      if (stopped) return;
      clear();
      stopped = true;
      stopTicker();
      process.off("exit", atExit);
      lines.splice(lines.indexOf(me), 1);
      top(term)?.draw();
    },
  };
}

/** RightNow answered that it is busy, and what was asked goes again by itself. */
export const BUSY = "RightNow is busy, this goes on by itself";

/** Moving reminders. The first press also prints the whole warning on a permanent line (core/press.ts). */
export const CTRL_C = {
  ready: "Ctrl-C stops, nothing is ordered",
  offered: "Ctrl-C twice takes this computer back",
  /** A paid run stands here, and the person has not yet said that it goes on: a press ends this start and nothing of the run. */
  waits: "Ctrl-C stops here, the paid run waits",
  run: "Ctrl-C twice ends this paid run for good",
  /** For AGAIN_MS after the first press, and then the usual words come back. */
  again: "Ctrl-C again within 10 s ends it for good",
  unused: "Ctrl-C again within 10 s for offer only",
  /** A read by itself, with no order behind it. */
  login: "Ctrl-C stops",
  /** A sign-in that waits for Authorize: the page has a life of its own, and a press on it still counts. */
  signs: "Ctrl-C ends the wait, not the page",
} as const;
/** What a window that lends this computer says once the work is done, in place of what Ctrl-C does there. */
export const WORK_DONE = "The work is done. Keep this window open until your kit has started here.";
