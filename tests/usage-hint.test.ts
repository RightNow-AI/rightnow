import { describe, expect, test } from "bun:test";
import { exampleOf, find, withUsage } from "../src/commands.ts";
import { CliError, usage } from "../src/core/errors.ts";
import { humanLines } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";

describe("a missing or extra argument names the command's own line", () => {
  test("rightnow run with no id: the hint is run's own example and its help, never a <command> stand-in", () => {
    const cmd = find(["run"])!.cmd;
    const e = withUsage(usage("Name the run id."), cmd);
    expect(e.hint).toBe(`Like this: ${exampleOf(cmd)}. All its flags: rightnow run --help.`);
    expect(e.hint).not.toContain("<command>");
    expect(e.message).toBe("Name the run id.");
    expect(e.code).toBe("usage");
  });

  test("a usage error with its own hint, and any other error, are kept as they are", () => {
    const cmd = find(["kit", "verify"])!.cmd;
    const own = usage("--detach with --last is not read.", "Drop one of them.");
    expect(withUsage(own, cmd)).toBe(own);
    const other = new CliError("signed_out","You are not signed in.", "auth");
    expect(withUsage(other, cmd)).toBe(other);
  });
});

describe("in a terminal, a sign-in that has no code yet is said once", () => {
  test("no code: nothing past the error's own hint, which says to run the sign-in", () => {
    expect(humanLines({ action: "sign_in", link: "https://www.rightnowai.co/cli/device", say: "x", wait_command: "rightnow login --json" })).toEqual([]);
  });

  test("with a code: the page, the code and what to run after", () => {
    expect(humanLines({ action: "sign_in", link: "https://www.rightnowai.co/cli/device", code: "ABCD-EFGH", say: "x", wait_command: "rightnow login --wait 90 --json" })).toEqual([
      `${marks().wait} Your step: this terminal needs a sign-in the workspace owner authorizes.`,
      "  Open: https://www.rightnowai.co/cli/device",
      "  Code: ABCD-EFGH",
      "  Then run: rightnow login --wait 90",
    ]);
  });
});
