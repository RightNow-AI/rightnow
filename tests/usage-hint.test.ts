import { describe, expect, test } from "bun:test";
import { exampleOf, find, withUsage } from "../src/commands.ts";
import { bool, parse, str, wordsPast } from "../src/core/args.ts";
import { ERRORS } from "../src/core/codes.ts";
import { CliError, usage } from "../src/core/errors.ts";
import { humanLines, nextStep } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";

test("recovery examples distinguish the run, kit home, exact kit folder and model folder", () => {
  expect(ERRORS.usage.next).toContain("rightnow COMMAND --help");
  expect(ERRORS.trace_invalid.next).toContain("rightnow trace check TRACE_FILE --json");
  expect(ERRORS.kit_not_delivered.next).toContain("rightnow kit pull RUN_ID --dir KIT_HOME --no-send --json");
  expect(ERRORS.kit_not_ready.next).toContain("rightnow run RUN_ID --wait --until done --json");
  expect(ERRORS.kit_not_ready.say).toContain("rightnow run RUN_ID --watch");
  for (const error of [ERRORS.verify_invalid, ERRORS.verify_output_invalid]) {
    expect(error.next).toContain("rightnow kit verify KIT_DIR --model MODEL_DIR --last --json");
    expect(error.next).not.toContain("--post");
  }
  for (const error of [ERRORS.request_not_open, ERRORS.run_not_running, ERRORS.run_started, ERRORS.no_kit]) {
    expect(error.next).toContain("rightnow run RUN_ID --json");
  }
  expect(ERRORS.quote_first.next).toContain("rightnow run RUN_ID --workspace-id WORKSPACE_ID --workspace SLUG --json");
  expect(ERRORS.quote_first.next).toContain("Never resend automatically");
});

test("short and long help still work after an unfinished option", () => {
  const flags = new Set(["help"]);
  for (const help of ["-h", "--help"]) {
    for (const line of [["logs", "sample", "--tail", help], ["--tail", help, "logs", "sample"]]) {
      const parsed = parse(line, flags);
      expect(bool(parsed, "help")).toBe(true);
      expect(parsed.flags.get("tail")).toBe(true);
      expect(parsed.words).toEqual(["logs", "sample"]);
      expect(wordsPast(line, flags)).toEqual(parsed.words);
    }
  }
});

test("literal and forwarded -h stay data alongside ordinary dash-prefixed values", () => {
  const parsed = parse(["--after=-h", "--offset", "-1", "--name", "-other", "--", "-h"]);
  expect(bool(parsed, "help")).toBe(false);
  expect(str(parsed, "after")).toBe("-h");
  expect(str(parsed, "offset")).toBe("-1");
  expect(str(parsed, "name")).toBe("-other");
  expect(parsed.rest).toEqual(["-h"]);
});

test("generated steps keep literal help and end markers as values in both interfaces", () => {
  for (const value of ["-h", "--help", "--", "--json", "--after", "-cursor"]) {
    const step = nextStep(["logs"], { name: "id", value: "run_sample01" }, { after: value });
    const parsed = parse(step.argv.slice(1), new Set(["help", "json"]));
    expect(str(parsed, "after")).toBe(value);
    expect(bool(parsed, "help")).toBe(false);
    expect(bool(parsed, "json")).toBe(true);
    expect(step.arguments).toEqual({ id: "run_sample01", after: value });
    expect(step.argv).toContain("--after=" + value);
  }
});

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
