import { describe, expect, test } from "bun:test";
import { openerAllowed } from "../src/auth/browser.ts";

// A test run must never put a real tab in the person's browser. Every test talks to a fake API on this
// machine, so a loopback API never opens a browser, whatever the link or the test seam says. RightNow's own API opens
// only the pinned page.

const PAGE = `https://www.rightnowai.co/cli/authorize#rncli_q_${"a".repeat(43)}`;
const LOOP_PAGE = `http://127.0.0.1:9/cli/authorize#rncli_q_${"b".repeat(43)}`;

describe("which sign-in may open a real browser", () => {
  test("a loopback API never opens one: not the pinned page, not the test stand-in", () => {
    for (const base of ["http://127.0.0.1:61977", "http://localhost:8080", "http://[::1]:3000"]) {
      expect(openerAllowed(PAGE, base, {}), base).toBe(false);
      expect(openerAllowed(LOOP_PAGE, base, { RIGHTNOW_TEST_OPENER: "fetch" }), base).toBe(false);
    }
  });

  test("RightNow's own API opens only the pinned page; an address that does not parse opens nothing", () => {
    expect(openerAllowed(PAGE, "https://www.rightnowai.co/api/v1", {})).toBe(true);
    expect(openerAllowed(`https://evil.example/cli/authorize#rncli_q_${"c".repeat(43)}`, "https://www.rightnowai.co/api/v1", {})).toBe(false);
    expect(openerAllowed(PAGE, "not a url", {})).toBe(false);
  });
});
