// docs/commands.json as scripts/catalog.ts builds it: the error codes an agent can branch on, the --json shape, and the
// one prompt for a coding agent. The catalog is built in memory here: importing the script writes no file.
import { describe, expect, test } from "bun:test";
import { agentPromptTemplate, renderAgentPrompt } from "../scripts/agent-prompt.ts";
import { buildCatalog } from "../scripts/catalog.ts";
import { ERRORS } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";
import { runFolder } from "../src/remote.ts";

const catalog = buildCatalog();
const RUN = "0b6f1c3e-5d2a-4b7e-9c1f-2a3b4c5d6e7f";
const prompt = renderAgentPrompt(catalog.agent_prompt, { run: RUN, model: "Qwen/Qwen3-4B" });

/** The catalog command a typed line names: the longest run of words that matches, after the binary. */
function commandOf(words: string[]) {
  return [...catalog.commands]
    .sort((a, b) => b.words.length - a.words.length)
    .find((c) => c.words.every((w, i) => words[i] === w));
}

describe("the error codes", () => {
  test("every code the CLI can print is listed once, with the exit code it ends with and a next step", () => {
    expect(catalog.errors.map((e) => e.code).sort()).toEqual(Object.keys(ERRORS).sort());
    for (const e of catalog.errors) {
      expect(e.exit).toBe(EXIT[ERRORS[e.code as keyof typeof ERRORS].exit]);
      expect(e.next.length).toBeGreaterThan(0);
    }
  });

  test("the --json sentence names next, error.data and the stderr events the commands emit", () => {
    for (const word of ["next", "argv", "error.data", "retry_after_s", "stderr", "started", "running", "download", "recording"]) {
      expect(catalog.json_flag).toContain(word);
    }
  });
});

describe("the agent prompt", () => {
  test("every command it names in backticks is one the CLI has, with only that command's flags", () => {
    const lines = [...catalog.agent_prompt.matchAll(/`rightnow ([^`]+)`/g)].map((m) => m[1]!.split(" "));
    expect(lines.length).toBeGreaterThan(10);
    for (const words of lines) {
      const c = commandOf(words);
      expect(c, words.join(" ")).toBeDefined();
      for (const w of words.slice(c!.words.length).filter((w) => w.startsWith("--"))) {
        const known = w === "--json" || c!.params.some((p) => !p.positional && `--${p.name}` === w);
        expect(known, `${w} on rightnow ${c!.name}`).toBe(true);
      }
    }
    // A flag named in running text is one a command has too.
    const flags = new Set(catalog.commands.flatMap((c) => c.params.filter((p) => !p.positional).map((p) => `--${p.name}`)));
    for (const [w] of catalog.agent_prompt.matchAll(/--[a-z][a-z-]*/g)) expect(w === "--json" || flags.has(w), w).toBe(true);
  });

  test("a command or flag the CLI does not have fails the build", () => {
    const without = (name: string, flag?: string) => ({
      ...catalog,
      commands: catalog.commands
        .filter((c) => flag !== undefined || c.name !== name)
        .map((c) => (c.name === name && flag ? { ...c, params: c.params.filter((p) => p.name !== flag) } : c)),
    });
    expect(() => agentPromptTemplate(without("kit verify", "last"))).toThrow("--last");
    expect(() => agentPromptTemplate(without("login", "wait"))).toThrow("--wait");
    expect(() => agentPromptTemplate(without("kit serve"))).toThrow("kit serve");
    expect(agentPromptTemplate(catalog)).toBe(catalog.agent_prompt);
  });

  test("the page fills in the run and the model, and the kit lands in the folder the CLI's own next step names", () => {
    expect(catalog.agent_prompt).toContain("{run}");
    expect(catalog.agent_prompt).toContain("{model}");
    expect(prompt).not.toMatch(/\{run\}|\{model\}/);
    expect(prompt).toContain(`rightnow kit pull ${RUN} --dir ${runFolder(RUN)} --json`);
    expect(prompt).toContain("the weights of Qwen/Qwen3-4B");
    expect(prompt).toContain(catalog.install.binary);
  });

  test("it keeps the safe order: ask, doctor, sign in, pull, check, find weights, ask, measure, show, send, then serve", () => {
    const order = [
      "ask me, then install it",
      "`rightnow doctor --json`",
      "`rightnow whoami --json`",
      "`rightnow login --json`",
      `\`rightnow run ${RUN} --json\``,
      `\`rightnow kit pull ${RUN}`,
      "`rightnow kit check KIT --json`",
      "never download weights",
      "Ask me once before you start the engine",
      "`rightnow kit warm KIT --model MODEL_DIR --json`",
      "This call sends nothing: `rightnow kit verify KIT --model MODEL_DIR --json`",
      "show me data.program.verdict and the parity first",
      "`rightnow kit verify KIT --model MODEL_DIR --last --post --json`",
      'Only if the measuring call ended with ok true and data.program.verdict "verified"',
      "`rightnow kit serve KIT --model MODEL_DIR --json`",
      "Do not start it yourself",
      "`rightnow kit rollback KIT --model MODEL_DIR --json`",
    ];
    let at = -1;
    for (const part of order) {
      const i = prompt.indexOf(part);
      expect(i, part).toBeGreaterThan(at);
      at = i;
    }
    expect(prompt).toContain("send nothing and tell me its error.code");
    expect(prompt).toContain("never send prompts, answers, keys, host names or file paths anywhere");
  });

  test("its words are plain: no semicolon, no long dash, nothing promised that is not built", () => {
    expect(prompt).not.toMatch(/[;–—]/);
    expect(prompt.toLowerCase()).not.toContain("coming soon");
    expect(prompt.toLowerCase()).not.toContain("replay");
  });
});
