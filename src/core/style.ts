/**
 * How a person reads the CLI in a terminal: a mark and a short line, then aligned key and value rows,
 * no paragraph. One colour means one thing, and only on a real terminal (never under --json, over MCP, in a pipe, with
 * NO_COLOR set or on TERM=dumb):
 *
 *   green   done          the line starts with the done mark
 *   yellow  your step     a step only the person takes (approve, pay), or the waiting mark
 *   red     failed        the line starts with the failed mark
 *   dim     next lines    "Next:" and the lines that only say what to run next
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

const SGR = { done: "32", person: "33", failed: "31", dim: "2" } as const;
const wrap = (code: string, s: string): string => `\u001b[${code}m${s}\u001b[0m`;

/**
 * A line that only says how a follow stands (RightNow lost, then back): dim, as a Next line is, when `on` (colourOn
 * for the stream it goes to), else plain. logs --follow and run --watch say them the same way.
 */
export function dimLine(s: string, on: boolean): string {
  return on ? wrap(SGR.dim, s) : s;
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
      if (t.startsWith("Next:") || t.startsWith("Then run:")) return wrap(SGR.dim, line);
      return line;
    })
    .join("\n");
}

/**
 * Key and value rows, the keys padded to one column, two spaces in. A row whose value is null, undefined or empty is
 * left out, so a block never shows an empty field.
 */
export function rows(pairs: readonly (readonly [string, string | number | null | undefined])[], indent = "  "): string[] {
  const kept = pairs.filter(([, v]) => v !== null && v !== undefined && v !== "") as [string, string | number][];
  if (kept.length === 0) return [];
  const width = Math.max(...kept.map(([k]) => k.length));
  return kept.map(([k, v]) => `${indent}${k.padEnd(width)}   ${v}`);
}
