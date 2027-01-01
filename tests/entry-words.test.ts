import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { RULES_PAGE } from "../src/ask-first.ts";
import { find } from "../src/commands.ts";
import { mcpTerminalLines } from "../src/main.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * The first words a person types: a command under another name, a flag that is no option, a word a command does not
 * take, and `rightnow mcp` typed in a terminal. Each says what was wrong and the one thing to type instead. Commands run
 * as the binary runs them (src/main.ts) against the local stand-in of the API.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";
let api: Fake;
let env: Record<string, string>;

async function cli(...args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, flat: err.replace(/\s+/g, " ") };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a command under another name", () => {
  test("self-update names rightnow upgrade and says what rightnow update takes", async () => {
    const r = await cli("self-update", "--human");
    expect(r.code).toBe(2);
    expect(r.flat).toContain("rightnow upgrade");
    expect(JSON.parse((await cli("self-update", "--json")).out)).toMatchObject({ error: { code: "usage", data: { did_you_mean: "upgrade" } } });
    expect(r.flat).toContain("rightnow update takes a newer kit.");
    expect(r.flat).not.toMatch(/curl |irm |install\.ps1|install\.sh/);
    expect(r.err).not.toContain("Did you mean: rightnow update");
  });

  test("upgrade is a command of its own: it shows the line, says what rightnow update takes, and installs nothing without a person", async () => {
    const r = await cli("upgrade", "--human");
    expect(r.code).toBe(0);
    expect(r.out).toContain("This upgrades the RightNow CLI. rightnow update is for a kit.");
    const doc = JSON.parse((await cli("upgrade", "--json")).out);
    expect(doc).toMatchObject({ ok: true, exit: 0, data: { ran: false, next_step: "If an order runs on this computer, let it end first. First confirm how this copy was installed. The line is for a standalone copy only. Show the install line. Only the person runs it." } });
    expect(r.out).toContain(doc.data.install);
  });

  test("ls, list, status and ps point at runs, and auth, signin and sign-in at login", async () => {
    for (const word of ["ls", "list", "status", "ps"]) expect((await cli(word, "--human")).err, word).toContain("\n  Did you mean: rightnow runs\n");
    for (const word of ["auth", "signin", "sign-in"]) expect((await cli(word, "--human")).err, word).toContain("\n  Did you mean: rightnow login\n");
  });

  test("the agent's message stays as it was, and its hint and error.data name the command meant", async () => {
    const r = await cli("ls", "--json");
    expect(r.code).toBe(2);
    expect(JSON.parse(r.out).error).toEqual({
      code: "usage",
      message: '"ls" is not a rightnow command.',
      hint: "Did you mean `rightnow runs`? Run `rightnow --help` for the list.",
      exit: 2,
      retry_safe: false,
      data: { did_you_mean: "runs" },
    });
    // upgrade names no command of rightnow's: no guess.
    expect(JSON.parse((await cli("upgrade", "--json")).out).error).not.toHaveProperty("data");
  });
});

describe("an everyday word that no command is called", () => {
  /** The person's lines after the first one, without the --human that a line keeps in an agent's shell, and the agent's error. */
  const heard = async (...words: string[]) => {
    const [person, agent] = await Promise.all([cli(...words, "--human"), cli(...words, "--json")]);
    expect([person.code, person.out, agent.code]).toEqual([2, "", 2]);
    return { lines: person.err.trimEnd().split("\n").slice(1).map(line => line.trim().replace(/ --human$/, "")), error: JSON.parse(agent.out).error as { hint: string; data?: unknown } };
  };

  test("a price leads to check and to the public price page, and never to profile", async () => {
    for (const word of ["price", "prices", "pricing", "cost", "costs", "quote"]) {
      const { lines, error } = await heard(word);
      expect(lines, word).toEqual(["What a run costs at most: rightnow check ORG/NAME --gpu KIND", "The public price page: https://www.rightnowai.co/pricing.md"]);
      expect([error.hint, error.data], word).toEqual(["Did you mean `rightnow check`? It says what a run costs at most. The public price page: https://www.rightnowai.co/pricing.md", { did_you_mean: "check" }]);
    }
    expect((await cli("help", "price", "--human")).err).toContain("\n  Try: rightnow check --help");
  });

  test("the end of a run names both commands, each with what it is for", async () => {
    for (const word of ["cancel", "abort", "kill"]) {
      const { lines, error } = await heard(word);
      expect(lines, word).toEqual(["Before payment, this takes a run back: rightnow withdraw RUN_ID", "Later, this names the page where you end it: rightnow stop RUN_ID"]);
      expect([error.hint, error.data], word).toEqual(["Before payment, `rightnow withdraw RUN_ID` takes a run back. Later, `rightnow stop RUN_ID` names the page where the person ends it.", undefined]);
    }
  });

  test("money back leads to the page of the money rules, in one word, in two and in quotes", async () => {
    for (const words of [["refund"], ["refunds"], ["money", "back"], ["money back"], ["money-back"]]) {
      const { lines, error } = await heard(...words);
      expect(lines, words.join(" ")).toEqual(["What a run may charge and what comes back:", RULES_PAGE]);
      expect([error.hint, error.data], words.join(" ")).toEqual([`What a run may charge and what comes back: ${RULES_PAGE}`, undefined]);
    }
  });

  test("a word for money leads to the page with the balance, the payments and the invoices", async () => {
    for (const words of [["invoice"], ["receipts"], ["bill"], ["billing"], ["balance"], ["topup"], ["top-up"], ["top", "up"], ["add-funds"], ["pay"]]) {
      const { lines, error } = await heard(...words);
      expect(lines, words.join(" ")).toEqual(["Balance, payments and invoices are in the console, under Settings, Billing:", "https://www.rightnowai.co/dashboard/settings/billing"]);
      expect([error.hint, error.data], words.join(" ")).toEqual(["The balance, the payments and the invoices are in the console, under Settings, Billing: https://www.rightnowai.co/dashboard/settings/billing", undefined]);
    }
  });

  test("a word that is only spelled like a command for something else gets no wrong neighbour", async () => {
    // verify is spelled like version and share like shape. Both mean something else.
    for (const [word, means, wrong] of [["verify", "kit verify", "version"], ["share", undefined, "shape"], ["demo", "check", "deploy"]] as const) {
      const { lines, error } = await heard(word);
      expect([error.data, lines.join(" ")], word).toEqual([means && { did_you_mean: means }, expect.not.stringContaining("rightnow " + wrong)]);
    }
    // They want the end of a lending, and the nearest command begins one.
    const { lines, error } = await heard("disconnect");
    expect([lines, error.hint, error.data]).toEqual([["To end the lending of this computer: rightnow connect --stop"], "If this computer is lent, `rightnow connect --stop` ends that. A run that works here then ends for good, and what it used can be charged. Only the person decides that.", undefined]);
    // A slip of the finger still finds its command, and no table word is a command.
    expect((await heard("profle")).lines).toEqual(["Did you mean: rightnow profile"]);
    for (const word of ["price", "cost", "cancel", "abort", "refund", "money", "delete", "disconnect"]) expect(find([word]), word).toBeNull();
  }, 60_000);
});

test("a workspace or a profile that was typed is never lost in the step after a wrong word", async () => {
  const step = async (...args: string[]) => JSON.parse((await cli(...args, "--json")).out) as { next?: { argv: string[] }[]; error: { data?: unknown } };
  expect((await step("ls")).next![0]!.argv).toEqual(["rightnow", "runs", "--json"]);
  for (const flags of [["--workspace", "sample"], ["--workspace=sample"], ["--workspace-id", "api_one"], ["--profile", "work"]]) {
    const said = await step("ls", ...flags);
    expect([said.next, said.error.data], flags.join(" ")).toEqual([undefined, { did_you_mean: "runs" }]);
  }
}, 60_000);

describe("a flag alone that is no option", () => {
  test("-v says so and points at --version, with no help on stdout", async () => {
    // A help flag beside it is never the one named.
    for (const args of [["-v"], ["-V"], ["--help", "-v"]]) {
      const flag = args.at(-1)!;
      const r = await cli(...args, "--human");
      expect(r.code).toBe(2);
      expect(r.out).toBe("");
      expect(r.err).toContain(`"${flag}" is not a rightnow option.`);
      expect(r.err).toContain("\n  Did you mean: rightnow --version\n");
      expect(r.err).not.toContain('"--help" is not');
    }
  });

  test("any other flag says which one, and where the list is", async () => {
    const r = await cli("--verbose", "--human");
    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain('"--verbose" is not a rightnow option.');
    expect(r.err).toContain("\n  Try: rightnow --help\n");
    const j = await cli("-v", "--json");
    expect(j.code).toBe(2);
    expect(JSON.parse(j.out).error).toMatchObject({ code: "usage", message: '"-v" is not a rightnow option.', hint: "Run `rightnow --help` for the list." });
    const h = await cli("-h", "--verbose", "--json");
    expect(h.code).toBe(2);
    expect(JSON.parse(h.out).error).toMatchObject({ code: "usage", message: '"--verbose" is not a rightnow option.' });
  });
});

describe("a word a command does not take", () => {
  test("runs with a run id points at run, and nothing is listed", async () => {
    const r = await cli("runs", "run_abc123", "--human");
    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).not.toContain("run_abc123");
    expect(r.err).toContain("\n  Try: rightnow run --help\n");
    const list = await cli("runs", "ls", "--human");
    expect(list.code).toBe(2);
    expect(list.err).toContain('"ls" is not an argument of rightnow runs.');
    expect(list.err).toContain("\n  It is the list by itself: rightnow runs\n");
    expect(list.err).not.toContain("rightnow run ls");
    expect(JSON.parse((await cli("catalog", "ls", "--json")).out).error).toMatchObject({ code: "usage", data: { did_you_mean: "catalog" }, hint: "Did you mean `rightnow catalog`? It is the list by itself." });
  });

  test("whoever looks for a list of kits is shown the runs, which each name theirs", async () => {
    for (const words of [["kits"], ["kit", "list"], ["kit", "ls"]]) {
      expect((await cli(...words, "--human")).err).toContain("\n  Your runs, each with its kit: rightnow runs\n");
      const told = JSON.parse((await cli(...words, "--json")).out);
      expect([told.error.data, told.next.map((n: { tool: string }) => n.tool)]).toEqual([{ did_you_mean: "runs" }, ["rightnow_runs"]]);
    }
  });

  test("whoami and version refuse it too, and the agent reads where the command's help is", async () => {
    const who = await cli("whoami", "extra", "--json");
    expect(who.code).toBe(2);
    expect(JSON.parse(who.out).error).toMatchObject({ code: "usage", message: '"extra" is not an argument of rightnow whoami.', hint: "Run `rightnow whoami --help` for what it takes." });
    const version = await cli("version", "extra", "--human");
    expect(version.code).toBe(2);
    expect(version.err).toContain("\n  Try: rightnow version --help\n");
    // Help still answers with a word given.
    expect((await cli("whoami", "extra", "--help")).code).toBe(0);
  });

  test("a refusal quotes a malformed flag by its name only, never the value typed after it", async () => {
    const eq = await cli("whoami", "--Api_Key=MARK-xyz-one", "--json");
    expect(eq.code).toBe(2);
    expect(eq.out + eq.err).not.toContain("MARK-xyz-one");
    expect(JSON.parse(eq.out).error).toMatchObject({ code: "usage", message: '"--Api_Key" is not a flag this command reads.' });
    // One dash, with a value after =: the name again, never the value.
    const dash = await cli("whoami", "-k=MARK-xyz-two", "--json");
    expect(dash.code).toBe(2);
    expect(dash.out + dash.err).not.toContain("MARK-xyz-two");
    expect(JSON.parse(dash.out).error.message).toBe('"-k" is not a flag this command reads. Flags start with two dashes.');
    // A flag alone, with no command: the same.
    const alone = await cli("--token=MARK-xyz-three", "--json");
    expect(alone.code).toBe(2);
    expect(alone.out + alone.err).not.toContain("MARK-xyz-three");
    expect(JSON.parse(alone.out).error.message).toBe('"--token" is not a rightnow option.');
    // Text that is no name at all (a key pasted where a flag goes) is never quoted.
    const pasted = `--${"Q".repeat(48)}`;
    const long = await cli("whoami", pasted, "--json");
    expect(long.code).toBe(2);
    expect(long.out + long.err).not.toContain("Q".repeat(48));
    expect(JSON.parse(long.out).error.message).toBe("A flag given is not one this command reads.");
  });

  test("a stray word as long as a pasted key is never quoted back; a short word still is", async () => {
    const key = `hf_${"a1B2".repeat(9)}`;
    const r = await cli("doctor", key, "--json");
    expect(r.code).toBe(2);
    expect(r.out + r.err).not.toContain(key);
    expect(JSON.parse(r.out).error).toMatchObject({ code: "usage", message: "A word given is not an argument of rightnow doctor." });
  });

  test("a pasted key typed where a command goes is never quoted back: as the command, under a group, or after help", async () => {
    const key = `hf_${"a1B2".repeat(11)}`;
    for (const args of [[key], ["kit", key], ["help", key], [key, "--human", "--json"]]) {
      const r = await cli(...args, ...(args.includes("--json") ? [] : ["--json"]));
      expect(r.code, args.join(" ")).toBe(2);
      expect(r.out + r.err, args.join(" ")).not.toContain(key);
      expect(JSON.parse(r.out).error.code, args.join(" ")).toBe("usage");
    }
    expect(JSON.parse((await cli(key, "--json")).out)).toMatchObject({ command: "help", error: { message: "A word given is not a rightnow command." } });
    expect(JSON.parse((await cli("kit", key, "--json")).out)).toMatchObject({ command: "kit", error: { message: "A word given is not a kit command." } });
    for (const args of [[key], ["kit", key], ["help", key]]) {
      const r = await cli(...args, "--human");
      expect(r.code, args.join(" ")).toBe(2);
      expect(r.out + r.err, args.join(" ")).not.toContain(key);
    }
    // A short mistyped word is still quoted, as a person reads it.
    expect(JSON.parse((await cli("kit", "pul", "--json")).out).error.message).toBe('"pul" is not a kit command.');
  });

  test("a flag's value is not a stray word: login --wait 5 still runs", async () => {
    const start = await cli("login", "--wait", "0", "--json");
    expect(JSON.parse(start.out).data).toMatchObject({ state: "pending" });
    api.approve();
    const done = await cli("login", "--wait", "5", "--json");
    expect(done.code).toBe(0);
    expect(JSON.parse(done.out).data).toMatchObject({ state: "signed_in" });
  });
});

describe("rightnow mcp typed in a terminal", () => {
  test("MCP setup keeps the command the person used, even with another rightnow on PATH", () => {
    for (const mode of ["full", "version-only", "plan-only"] as const) {
      const lines = mcpTerminalLines(true, mode);
      expect(lines[0]).toContain(mode === "version-only" ? "rightnow_version" : mode === "plan-only" ? "Local plan only" : "stdin and stdout");
      expect(lines[0]!.includes("--version-only")).toBe(mode === "version-only");
      expect(lines[0]!.includes("--plan-only")).toBe(mode === "plan-only");
      expect(lines).toContain("Ctrl-C stops it.");
      expect(lines.at(-1)).toContain("add --config to the command you just ran");
      expect(lines.join("\n")).not.toContain("rightnow mcp");
      expect(mcpTerminalLines(false, mode)).toEqual([]);
    }
  });

  test("started on pipes, it writes nothing a host did not ask for", async () => {
    const r = await cli("mcp");
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(r.err).toBe("");
  });
});
