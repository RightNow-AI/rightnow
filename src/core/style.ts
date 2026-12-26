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
 * Commands write plain text with the marks below; emit paints it (output.ts). The old Windows console cannot draw the
 * marks, so it gets plain characters instead.
 */

export interface Marks { done: string; wait: string; failed: string; going: string }

export function marks(env: Record<string, string | undefined> = process.env, platform: string = process.platform): Marks {
  return platform === "win32" && !env.WT_SESSION
    ? { done: "+", wait: "*", failed: "x", going: "-" }
    : { done: "✓", wait: "●", failed: "✗", going: "○" };
}

/** Colour only on a real terminal: not in a pipe, not with NO_COLOR, not on TERM=dumb. */
export function colourOn(tty: boolean, env: Record<string, string | undefined> = process.env): boolean {
  return tty && (env.NO_COLOR === undefined || env.NO_COLOR === "") && env.TERM !== "dumb";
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
      return line.replace(/^  ((?:-h, )?--[a-z][\w-]*(?= |$)|[a-z][\w-]*(?=  |$)|[A-Z][A-Z_0-9]*(?==)|\d+(?=  |$))/, (_, key) => "  " + wrap(SGR.bold, key));
    }
    return line.replace(/^(  )?(Usage:|Set up:|Today:|Guide:|Plan:|Account:|Preview:|Sign in:|Check:|Agent:|Resume:|Help on one:|Environment:)(?= |$)/, (_, indent, label) => (indent ?? "") + wrap(SGR.bold, label));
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
 * the same thing.
 */
export function paintLines(text: string, on: boolean, m: Marks = marks()): string {
  if (!on) return text;
  return text
    .split("\n")
    .map((line) => {
      const t = line.trimStart();
      if (t.startsWith(`${m.done} `)) return wrap(SGR.done, line);
      if (t.startsWith(`${m.failed} `)) return wrap(SGR.failed, line);
      if (t.startsWith(`${m.wait} `)) return wrap(SGR.person, line);
      if (line === "Follow this run" || line === "For a new run only" ||
          line === "Local preview. Nothing sent." || line === "Proposed RightNow check body") return wrap(SGR.bold, line);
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
