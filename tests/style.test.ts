import { describe, expect, test } from "bun:test";
import { colourOn, marks, paintLines, rows } from "../src/core/style.ts";

// The terminal's look: one colour means one thing, only on a real terminal, and rows line up.

const ESC = "\u001b[";

describe("one colour, one meaning, only on a real terminal", () => {
  const m = marks({}, "linux");

  test("done is green, the person's step yellow, a failure red, a next label dim; any other line keeps no colour", () => {
    const out = paintLines([`${m.done} Signed in`, `${m.wait} Your step: pay on the run's page.`, `${m.failed} Not found.`, "Next: rightnow runs", "  scopes   optimizations"].join("\n"), true, m).split("\n");
    expect(out[0]).toBe(`${ESC}32m${m.done} Signed in${ESC}0m`);
    expect(out[1]).toBe(`${ESC}33m${m.wait} Your step: pay on the run's page.${ESC}0m`);
    expect(out[2]).toBe(`${ESC}31m${m.failed} Not found.${ESC}0m`);
    expect(out[3]).toBe(`${ESC}2mNext:${ESC}0m rightnow runs`);
    expect(out[4]).toBe("  scopes   optimizations");
  });

  test("preview headings stand out without changing a single byte of the proposed body", () => {
    const head = "Local preview. No details sent.", title = "Proposed RightNow check body";
    const body = JSON.stringify({ preference: "speed_per_user" }, null, 2);
    const text = [head, "  Load   8 requests at once", "", title, body].join("\n");
    const painted = paintLines(text, true, m);
    for (const label of [head, title]) expect(painted).toContain(ESC + "1m" + label + ESC + "0m");
    expect(painted.slice(painted.indexOf("{"))).toBe(body);
    expect(paintLines(text, false, m)).toBe(text);
  });

  test("no colour in a pipe, with NO_COLOR set, or on TERM=dumb", () => {
    expect(colourOn(false, {})).toBe(false);
    expect(colourOn(true, { NO_COLOR: "1" })).toBe(false);
    expect(colourOn(true, { RIGHTNOW_QUIET: "1" })).toBe(false);
    expect(colourOn(true, { TERM: "dumb" })).toBe(false);
    expect(colourOn(true, {})).toBe(true);
    expect(paintLines(`${m.done} ok`, false, m)).toBe(`${m.done} ok`);
  });

  test("the old Windows console gets plain marks; Windows Terminal, macOS and Linux get the drawn ones", () => {
    expect(marks({}, "win32")).toEqual({ done: "+", wait: "*", failed: "x", going: "-" });
    expect(marks({ WT_SESSION: "1" }, "win32").done).toBe("✓");
    // A locale that names another character set gets the plain ones. The first that is set decides, and none set says nothing.
    for (const env of [{ LC_ALL: "C" }, { LANG: "de_DE.ISO-8859-1" }, { LC_CTYPE: "POSIX", LANG: "en_US.UTF-8" }]) expect([env, marks(env, "linux").done]).toEqual([env, "+"]);
    for (const env of [{}, { LANG: "" }, { LANG: "en_US.UTF-8" }, { LANG: "C.utf8" }, { LC_ALL: "C.UTF-8", LANG: "C" }]) expect([env, marks(env, "linux").done]).toEqual([env, "✓"]);
    expect(marks({}, "darwin").going).toBe("○");
    // Linux's own console has no such letters in its font.
    expect(marks({ TERM: "linux", LANG: "en_US.UTF-8" }, "linux").done).toBe("+");
  });

  test("on Windows each terminal that draws the marks gets them, by what it leaves in its shell", () => {
    for (const env of [{ TERM_PROGRAM: "vscode" }, { TERM_PROGRAM: "WezTerm" }, { TERM_PROGRAM: "mintty", TERM: "xterm" }, { TERMINUS_SUBLIME: "1" }, { ConEmuTask: "{cmd::Cmder}" },
      { TERMINAL_EMULATOR: "JetBrains-JediTerm" }, { TERM: "xterm-256color" }, { TERM: "alacritty" }, { WT_SESSION: "1", LANG: "C" }]) expect([env, marks(env, "win32").done]).toEqual([env, "✓"]);
    // What nobody knows is taken for the old console, and so is a shell whose letters are of another set.
    for (const env of [{ TERM_PROGRAM: "something" }, { TERM: "cygwin" }, { TERM: "dumb" }, { ConEmuTask: "{cmd}" }, { TERM: "xterm-256color", LANG: "de_DE.ISO-8859-1" }]) expect([env, marks(env, "win32").done]).toEqual([env, "+"]);
  });
});

describe("rows", () => {
  test("keys pad to one column, and an empty value leaves its row out", () => {
    expect(rows([["kit", "ready"], ["run budget", "90 minutes"], ["declined", null], ["note", ""], ["count", 2]])).toEqual([
      "  kit          ready",
      "  run budget   90 minutes",
      "  count        2",
    ]);
    expect(rows([["a", null]])).toEqual([]);
  });
});

describe("the host a sign-in names, as a claim", () => {
  test("each host by its own variable; a plain terminal names none", async () => {
    const { agentHost, hostLabel } = await import("../src/core/agent.ts");
    expect(hostLabel({ CLAUDECODE: "1" })).toBe("Claude Code");
    expect(hostLabel({ CODEX_SANDBOX: "seatbelt" })).toBe("Codex");
    // Without its sandbox Codex still gives its shell the number of the talk. A person's terminal has none, whatever Codex keeps on the machine.
    for (const label of [hostLabel, agentHost]) {
      expect(label({ CODEX_THREAD_ID: "0199-ab" })).toBe("Codex");
      for (const own of [{ CODEX_THREAD_ID: "" }, { CODEX_HOME: "/data/.codex" }, { CODEX_API_KEY: "x", PATH: "/opt/codex/bin" }]) expect(label(own)).toBe(null);
    }
    expect(hostLabel({ CURSOR_TRACE_ID: "abc", TERM_PROGRAM: "vscode" })).toBe("Cursor");
    expect(hostLabel({ TERM_PROGRAM: "vscode" })).toBe("VS Code");
    expect(hostLabel({})).toBe(null);
  });
});
