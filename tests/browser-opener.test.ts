import { describe, expect, test } from "bun:test";
import { openerAllowed, openRunPage } from "../src/auth/browser.ts";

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

describe("run --open: the run's page in this computer's browser", () => {
  const ID = "run_open001";
  const RUN_PAGE = `https://www.rightnowai.co/dashboard/optimizations/${ID}`;
  const API = "https://www.rightnowai.co/api/cli/v1";
  // A computer where a browser opens: no CI, no SSH, a real network address.
  const here: { env: Record<string, string>; plat: string; net: () => Record<string, never[]> } = { env: {}, plat: "win32", net: () => ({ eth0: [{ internal: false } as never] }) };
  const opened = (url: string, id = ID, base = API, o: Partial<typeof here> = {}) => {
    const argvs: string[][] = [];
    const did = openRunPage(url, id, base, { ...here, ...o, start: (argv) => void argvs.push(argv) });
    return { did, argvs };
  };

  test("a run page RightNow named for this run opens once, through the platform's own opener with the page as one argument", () => {
    const r = opened(RUN_PAGE);
    expect(r.did).toBe(true);
    expect(r.argvs).toHaveLength(1);
    expect(r.argvs[0]!.at(-1)).toBe(RUN_PAGE);
    // In a named workspace, and on its Kit tab, too.
    expect(opened(`https://www.rightnowai.co/dashboard/acme/optimizations/${ID}`).did).toBe(true);
    expect(opened(`${RUN_PAGE}?tab=kit#run-kit`).did).toBe(true);
  });

  test("anything else opens nothing: another site, another run, a loopback API, CI, SSH, or a sandbox with no network", () => {
    expect(opened(`https://evil.example/dashboard/optimizations/${ID}`).argvs).toEqual([]);
    expect(opened(`${RUN_PAGE}?next=https://evil.example`).argvs).toEqual([]);
    expect(opened(RUN_PAGE, "run_other01").argvs).toEqual([]);
    expect(opened(RUN_PAGE, ID, "http://127.0.0.1:61977").argvs).toEqual([]);
    expect(opened(RUN_PAGE, ID, API, { env: { CI: "1" } }).argvs).toEqual([]);
    expect(opened(RUN_PAGE, ID, API, { env: { SSH_CONNECTION: "1 2 3 4" } }).argvs).toEqual([]);
    expect(opened(RUN_PAGE, ID, API, { net: () => ({ lo: [{ internal: true } as never] }) }).argvs).toEqual([]);
    // The sign-in opener's own page stays the only one it opens.
    expect(openerAllowed(RUN_PAGE, API, {})).toBe(false);
  });
});
