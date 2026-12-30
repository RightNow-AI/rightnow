/**
 * How a person reads the CLI in a terminal: a mark and a short line, then aligned key and value rows,
 * no paragraph. One colour means one thing, and only on a real terminal (never under --json, over MCP, in a pipe, with
 * NO_COLOR set or on TERM=dumb):
 *
 *   green   done          the line starts with the done mark
 *   yellow  your step     a step only the person takes (approve, pay), or the waiting mark
 *   red     failed        the line starts with the failed mark
 *   dim     next labels   "Next:" and "Then run:", leaving the command plain
 *   bold    help          headings, action labels and row names
 *
 * A person's list of runs (runs-list.ts) paints the sign and the word of a state alone, with two colours more, so that
 * every state has its own: cyan for a run that works, magenta for one that was stopped. See RUN_COLOURS.
 *
 * Commands write plain text with the marks below; emit paints it (output.ts). The old Windows console and Linux's own one
 * cannot draw the marks, so they get plain characters instead, and so does a terminal whose locale names another character
 * set than UTF-8.
 */

import { AsyncLocalStorage } from "node:async_hooks";

// Nested commands share the terminal setting. Other calls and child environments do not.
const quiet = new AsyncLocalStorage<boolean>();
export const quietly = <T>(work: () => T): T => quiet.run(true, work);
export const quietOn = (env: Record<string, string | undefined> = process.env): boolean =>
  quiet.getStore() === true || env.RIGHTNOW_QUIET === "1";

export interface Marks { done: string; wait: string; failed: string; going: string }

/** The first of these that is set decides, as every program there reads it. None set says nothing of the terminal, and most containers set none. */
const otherLetters = (env: Record<string, string | undefined>): boolean => {
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG;
  return !!locale && !/utf-?8/i.test(locale);
};
/** The terminals on Windows that draw them, each by what it leaves in its shell. What says nothing of itself is the old console. */
const drawsOnWindows = (env: Record<string, string | undefined>): boolean =>
  /^(?:vscode|WezTerm|mintty|Terminus-Sublime)$/.test(env.TERM_PROGRAM ?? "") || !!env.TERMINUS_SUBLIME || env.ConEmuTask === "{cmd::Cmder}" ||
  env.TERMINAL_EMULATOR === "JetBrains-JediTerm" || /^(?:xterm-256color|alacritty|rxvt-unicode(?:-256color)?)$/.test(env.TERM ?? "");
export function marks(env: Record<string, string | undefined> = process.env, platform: string = process.platform): Marks {
  const plain = platform === "win32" ? !env.WT_SESSION && (!drawsOnWindows(env) || otherLetters(env)) : env.TERM === "linux" || otherLetters(env);
  return plain
    ? { done: "+", wait: "*", failed: "x", going: "-" }
    : { done: "✓", wait: "●", failed: "✗", going: "○" };
}

/** Colour only on a real terminal: not in a pipe, not with NO_COLOR, not on TERM=dumb. */
export function colourOn(tty: boolean, env: Record<string, string | undefined> = process.env): boolean {
  return tty && !quietOn(env) && (env.NO_COLOR === undefined || env.NO_COLOR === "") && env.TERM !== "dumb";
}

/**
 * How a run stands, at one look: it works, it waits for its owner, it waits for us or its turn, and how it ended. The sign says
 * it alone, for a terminal without colour. One word of a state has one sign.
 */
export type RunSign = "works" | "yours" | "waits" | "gain" | "without" | "stopped" | "failed";
export const runSigns = (m: Marks): Readonly<Record<RunSign, string>> => {
  const plain = m.done === "+";
  return { works: plain ? ">" : "◐", yours: m.wait, waits: plain ? "." : "·", gain: m.done, without: m.going, stopped: plain ? "#" : "■", failed: m.failed };
};
/** The colour of each. A run that ended without a gain has none: that is an outcome, and nothing that somebody has to look at. */
const RUN_COLOURS: Readonly<Record<RunSign, string | null>> = { works: "36", yours: "33", waits: "2", gain: "32", without: null, stopped: "35", failed: "31" };
/** Its sign, which begins the line, and the word of its state, where it stands. The ID and the model stay plain to read and to copy. */
export function paintSign(line: string, sign: RunSign, word?: { at: number; length: number }): string {
  const code = RUN_COLOURS[sign];
  if (code === null) return line;
  const rest = word ? line.slice(1, word.at) + wrap(code, line.slice(word.at, word.at + word.length)) + line.slice(word.at + word.length) : line.slice(1);
  return wrap(code, line.slice(0, 1)) + rest;
}

const SGR = { done: "32", person: "33", failed: "31", dim: "2", bold: "1" } as const;
const wrap = (code: string, s: string): string => `\u001b[${code}m${s}\u001b[0m`;

/** Emphasize help labels and row names. Keep argument values and examples plain for copying. */
export function paintHelp(text: string, on: boolean): string {
  if (!on) return text;
  let rows = false;
  return text.split("\n").map((line) => {
    if (!line) rows = false;
    if (/^[A-Za-z][A-Za-z ]*:$/.test(line)) {
      rows = line !== "Example:" && line !== "Help on one:" && line !== "More:" && line !== "Start here:";
      return wrap(SGR.bold, line);
    }
    if (rows) {
      // Keys start two spaces in. A command is followed by the column gap, a flag may take an argument.
      return line.replace(/^  ((?:-[a-z], )?--[a-z][\w-]*(?= |$)|[a-z][\w-]*(?=  |$)|[A-Z][A-Z_0-9]*(?==)|\d+(?=  |$))/, (_, key) => "  " + wrap(SGR.bold, key));
    }
    return line.replace(/^(  )?(Usage:|Prepare:|Optimize:|Set up:|Today:|Guide:|Plan:|Account:|Preview:|Sign in:|Check:|Agent:|Resume:|Help on one:|Environment:|More:)(?= |$)/, (_, indent, label) => (indent ?? "") + wrap(SGR.bold, label));
  }).join("\n");
}

/**
 * A line that only says how a follow stands (RightNow lost, then back): dim, as a Next label is, when `on` (colourOn
 * for the stream it goes to), else plain. logs --follow and run --watch say them the same way.
 */
export function dimLine(s: string, on: boolean): string {
  return on ? wrap(SGR.dim, s) : s;
}

/** The row of a list that is chosen now. Its sign says it too, so nobody needs the weight of the letters. */
export function boldLine(s: string, on: boolean): string {
  return on ? wrap(SGR.bold, s) : s;
}

/**
 * Paints the lines a command wrote, by what each one starts with. Nothing else is coloured, so a colour always means
 * the same thing. `own`: lines that the command painted itself, by their plain words.
 */
export function paintLines(text: string, on: boolean, m: Marks = marks(), own?: ReadonlyMap<string, string>): string {
  if (!on) return text;
  return text
    .split("\n")
    .map((line) => {
      const painted = own?.get(line);
      if (painted !== undefined) return painted;
      const t = line.trimStart();
      if (t.startsWith(`${m.done} `)) return wrap(SGR.done, line);
      if (t.startsWith(`${m.failed} `)) return wrap(SGR.failed, line);
      if (t.startsWith(`${m.wait} `)) return wrap(SGR.person, line);
      if (line === "Follow this run" || line === "For a new run only" ||
          line === "Local preview. No details sent." || line === "Proposed RightNow check body") return wrap(SGR.bold, line);
      if (line.startsWith("  Open: ")) return line.replace("Open:", wrap(SGR.bold, "Open:"));
      // Leave the command at normal contrast, with no escape sequences in the copyable suffix.
      return line.replace(/^\s*(?:Next:|Then run:)/, (label) => wrap(SGR.dim, label));
    })
    .join("\n");
}

/**
 * Key and value rows, the keys padded to one column, two spaces in. A row whose value is null, undefined or empty is
 * left out, so a block never shows an empty field. A terminal can wrap
 * the value without guessing where the padding ends.
 */
export function rows(pairs: readonly (readonly [string, string | number | null | undefined])[], indent = "  ",
  format?: (prefix: string, value: string) => string): string[] {
  const kept = pairs.filter(([, v]) => v !== null && v !== undefined && v !== "") as [string, string | number][];
  if (kept.length === 0) return [];
  const width = Math.max(...kept.map(([k]) => k.length));
  return kept.map(([k, v]) => {
    const prefix = indent + k.padEnd(width) + "   ";
    return format ? format(prefix, String(v)) : prefix + v;
  });
}
