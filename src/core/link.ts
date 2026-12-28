import { colourOn } from "./style.ts";

/**
 * AN ADDRESS THAT CAN BE CLICKED, in a person's own terminal (the OSC 8 mark). The rule, whole:
 *
 * 1. The host is the fixed text below. No answer, no setting and no flag names it.
 * 2. Where a click goes is never taken from the text that is shown. It is made here, out of that host, a path of the lists
 *    below and, for a run, an ID that is a UUID and nothing else. Only when what was made is letter for letter what stands on
 *    the screen does the mark go around it. Every other address stands there as plain text.
 * 3. What was made is read back as an address: the host has to be ours, with no name and no password in it.
 * 4. Before any mark is set, every escape that is no colour or cursor step, and every control character of the second set, is
 *    dropped from the whole text. So nothing in it can open a mark of its own or end one of ours.
 * 5. Marks are set at the last gate before the terminal (output.ts processIo), and only for a person at a terminal that is
 *    known to take them. A pipe, a file, --json, MCP, an agent's shell, CI, NO_COLOR and TERM=dumb never get one.
 */
const SITE = "https://www.rightnowai.co";
/** Pages without a part that changes. What a command reads (an installer) is no page and stays out. */
const PAGES: readonly string[] = ["/pricing", "/pricing.md", "/privacy", "/optimization-terms", "/docs/optimizations/cli", "/agents/optimize.md", "/cli/device",
  "/dashboard/optimizations", "/dashboard/support", "/dashboard/settings/billing", "/dashboard/settings/cli#terminals"];
/** Pages of one run: what stands before its ID, and what stands behind it. */
const RUN_PAGES: readonly (readonly [string, string])[] = [["/dashboard/optimizations/", ""], ["/dashboard/optimizations/", "?tab=kit#run-kit"], ["/dashboard/support?run=", ""]];
const RUN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The page of ours whose address stands there, made anew from the texts above, or null for every other text. */
export function ownPage(shown: string): string | null {
  const made = [
    ...PAGES.map(path => SITE + path),
    ...RUN_PAGES.flatMap(([before, after]) => {
      const id = shown.slice(SITE.length + before.length).slice(0, 36);
      return RUN.test(id) ? [SITE + before + id + after] : [];
    }),
  ].find(address => address === shown);
  if (made === undefined) return null;
  const url = new URL(made);
  return url.origin === SITE && url.href === made && url.username === "" && url.password === "" ? made : null;
}

/** ESC that begins no colour and no cursor step, and the control characters U+0080 to U+009F: what a mark is opened and ended with. */
const MARK_PARTS = /\u001b(?!\[)|[\u0080-\u009f]/g;
/** An address on the screen: after a space, a bracket or a line's start, up to the next space. Its full stop is none of it, nor is the end of a colour. */
const ADDRESS = /(?<=^|[\s(])(https:\/\/\S{1,400}?)(?=[.,:;!?)]{0,3}(?:\u001b\[0m)?(?:\s|$))/gm;

/** A text for a person's terminal: nothing in it can open or end a mark, and with `links` our own pages can be clicked. */
export function forTerminal(text: string, links: boolean): string {
  const safe = text.replace(MARK_PARTS, "");
  if (!links) return safe;
  return safe.replace(ADDRESS, shown => {
    const page = ownPage(shown);
    return page === null ? shown : `\u001b]8;;${page}\u001b\\${page}\u001b]8;;\u001b\\`;
  });
}

/** Terminals by the name that they give themselves, from which version on. */
const KNOWN: Readonly<Record<string, readonly [number, number]>> = { "iTerm.app": [3, 1], WezTerm: [0, 0], ghostty: [0, 0], vscode: [1, 72], tmux: [3, 4] };
/** Whether this terminal is known to take such a mark. Every other one could show its letters, so it gets none. */
export function linksOn(tty: boolean, env: Record<string, string | undefined> = process.env): boolean {
  if (!colourOn(tty, env) || env.CI || env.TERMINAL_EMULATOR || (env.TERM?.startsWith("screen") && env.TERM_PROGRAM !== "tmux")) return false;
  if (env.TERM_PROGRAM) {
    const from = Object.hasOwn(KNOWN, env.TERM_PROGRAM) ? KNOWN[env.TERM_PROGRAM]! : null;
    if (from === null) return false;
    const [major = 0, minor = 0] = (/^\d+(?:\.\d+)?/.exec(env.TERM_PROGRAM_VERSION ?? "")?.[0] ?? "0.0").split(".").map(Number);
    return major > from[0] || (major === from[0] && minor >= from[1]);
  }
  // Inside tmux without its name, or in any other program between, nobody knows what arrives.
  if (env.TMUX || env.STY) return false;
  return !!env.WT_SESSION || Number(env.VTE_VERSION ?? 0) >= 5001 || /^(?:xterm-kitty|xterm-ghostty|alacritty|foot|foot-extra|wezterm)$/.test(env.TERM ?? "");
}
