import { describe, expect, test } from "bun:test";
import { colourOn, marks, paintLines, rows } from "../src/core/style.ts";

// The terminal's look: one colour means one thing, only on a real terminal, and rows line up.

const ESC = "\u001b[";

describe("one colour, one meaning, only on a real terminal", () => {
  const m = marks({}, "linux");

  test("done is green, the person's step yellow, a failure red, a next line dim; any other line keeps no colour", () => {
    const out = paintLines([`${m.done} Signed in`, `${m.wait} Your step: pay on the run's page.`, `${m.failed} Not found.`, "Next: rightnow runs", "  scopes   optimizations"].join("\n"), true, m).split("\n");
    expect(out[0]).toBe(`${ESC}32m${m.done} Signed in${ESC}0m`);
    expect(out[1]).toBe(`${ESC}33m${m.wait} Your step: pay on the run's page.${ESC}0m`);
    expect(out[2]).toBe(`${ESC}31m${m.failed} Not found.${ESC}0m`);
    expect(out[3]).toBe(`${ESC}2mNext: rightnow runs${ESC}0m`);
    expect(out[4]).toBe("  scopes   optimizations");
  });

  test("no colour in a pipe, with NO_COLOR set, or on TERM=dumb", () => {
    expect(colourOn(false, {})).toBe(false);
    expect(colourOn(true, { NO_COLOR: "1" })).toBe(false);
    expect(colourOn(true, { TERM: "dumb" })).toBe(false);
    expect(colourOn(true, {})).toBe(true);
    expect(paintLines(`${m.done} ok`, false, m)).toBe(`${m.done} ok`);
  });

  test("the old Windows console gets plain marks; Windows Terminal, macOS and Linux get the drawn ones", () => {
    expect(marks({}, "win32")).toEqual({ done: "+", wait: "*", failed: "x", going: "-" });
    expect(marks({ WT_SESSION: "1" }, "win32").done).toBe("✓");
    expect(marks({}, "darwin").going).toBe("○");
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
    const { hostLabel } = await import("../src/core/agent.ts");
    expect(hostLabel({ CLAUDECODE: "1" })).toBe("Claude Code");
    expect(hostLabel({ CODEX_SANDBOX: "seatbelt" })).toBe("Codex");
    expect(hostLabel({ CURSOR_TRACE_ID: "abc", TERM_PROGRAM: "vscode" })).toBe("Cursor");
    expect(hostLabel({ TERM_PROGRAM: "vscode" })).toBe("VS Code");
    expect(hostLabel({})).toBe(null);
  });
});
