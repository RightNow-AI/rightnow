import { describe, expect, test } from "bun:test";
import { agentContinuePromptTemplate, agentPromptTemplate, agentReviewPromptTemplate } from "../scripts/agent-prompt.ts";
import { buildCatalog } from "../scripts/catalog.ts";
import { GUIDE, START_PROMPT } from "../src/agent/text.ts";
import { COMMANDS, type Command } from "../src/commands.ts";
import { gradeOf } from "../src/machine/doctor.ts";
import { INSTRUCTIONS, toolList } from "../src/mcp.ts";
import { FAKE_CATALOG } from "./fake-api.ts";

/**
 * The guide, the prompt a person pastes, the published prompts and the MCP instructions name commands, flags, closed
 * words and tools. Each one must be what this CLI has today, so an agent that follows the words never reaches for a
 * flag, a value or a tool that is not there (G40). Every line is read from the texts themselves, never typed here.
 */

const catalog = buildCatalog();
const TEXTS: Record<string, string> = {
  guide: GUIDE,
  prompt: START_PROMPT,
  agent_prompt: agentPromptTemplate(catalog),
  agent_review_prompt: agentReviewPromptTemplate(catalog),
  agent_continue_prompt: agentContinuePromptTemplate(catalog),
  instructions: INSTRUCTIONS,
};

/** First words of the commands a person or an agent types, and mcp (the server, main.ts). */
const FIRST = new Set([...COMMANDS.map((c) => c.words[0]!), "mcp"]);

/** A word as it sits in running text: backticks, quotes, brackets and the sentence's own marks taken off. */
const bare = (w: string): string => w.replace(/^[`("']+/, "").replace(/[`)"',.:]+$/, "");

/** A stand-in for a value of the person's (RUN, ORG/NAME, KIND:N, <dir>, ~/rightnow/RUN): never checked as a word. */
const standIn = (w: string): boolean => /^<[^>]+>$/.test(w) || /^[A-Z][A-Z0-9_]*(?:[:/][A-Z0-9_]+)*$/.test(w) || /[A-Z]{2,}/.test(w) || /^[~/.]/.test(w) || /\.json$/.test(w) || /^https?:/.test(w) || /^[0-9]+$/.test(w);

interface Line {
  text: string;
  cmd: Command | null;
  words: string[];
}

/** Every `rightnow <command> ...` a text names, in backticks or in running prose, as far as its flags go. */
function linesOf(text: string): Line[] {
  const out: Line[] = [];
  // A look-ahead, so a second command on the same line is read too.
  for (const m of text.matchAll(/(?<![\w/<-])rightnow (?=([^\n]*))/g)) {
    const words = m[1]!.split(/\s+/).map(bare);
    if (!FIRST.has(words[0] ?? "")) continue; // prose: the rightnow CLI, rightnow is not found
    if (words[0] === "mcp") continue;
    const cmd = [...COMMANDS].sort((a, b) => b.words.length - a.words.length).find((c) => c.words.every((w, i) => words[i] === w)) ?? null;
    out.push({ text: `rightnow ${m[1]!.slice(0, 80)}`, cmd, words });
  }
  return out;
}

/** Walk a line's words after its command: a positional, flags the command has, and each flag's value. */
function checkLine(l: Line): string[] {
  const bad: string[] = [];
  if (!l.cmd) return [`${l.text}: no such command`];
  const rest = l.words.slice(l.cmd.words.length);
  let i = 0;
  if (l.cmd.params.some((p) => p.positional) && rest[0] !== undefined && !rest[0].startsWith("--")) i = 1;
  for (; i < rest.length; i++) {
    const w = rest[i]!;
    if (!w.startsWith("--")) break; // the sentence goes on
    if (w === "--json" || w === "--human" || w === "--help") continue;
    const p = l.cmd.params.find((q) => !q.positional && `--${q.name}` === w);
    if (!p) {
      bad.push(`${l.text}: ${w} is not a flag of rightnow ${l.cmd.words.join(" ")}`);
      continue;
    }
    if (p.type === "boolean") continue;
    const v = rest[i + 1];
    if (v === undefined || v.startsWith("--")) continue;
    i++;
    if (p.enum && !standIn(v) && !p.enum.includes(v)) bad.push(`${l.text}: ${v} is not a value of ${w} (${p.enum.join(", ")})`);
    if (p.type === "number" && !standIn(v) && !/^[0-9]+(\.[0-9]+)?$/.test(v)) bad.push(`${l.text}: ${v} is not a number for ${w}`);
  }
  return bad;
}

describe("every command line the agent texts name is one the CLI has (G40)", () => {
  test("each text names commands, and every one runs with only its own flags and values", () => {
    for (const [name, text] of Object.entries(TEXTS)) {
      const lines = linesOf(text);
      expect(lines.length, name).toBeGreaterThan(name === "instructions" || name === "agent_review_prompt" ? 0 : 2);
      expect(lines.flatMap(checkLine), name).toEqual([]);
    }
  });

  test("the reader catches a flag, a value and a command that are not there", () => {
    const wrong = linesOf("Run rightnow run RUN --wait --until later --json, then rightnow kit verify KIT --modle M, then rightnow kit fly.");
    expect(wrong.flatMap(checkLine).map((s) => s.split(": ").pop())).toEqual(["later is not a value of --until (done)", "--modle is not a flag of rightnow kit verify", "no such command"]);
  });

  test("a goal the guide offers as --preference is one RightNow's catalog takes today", () => {
    const offered = new Set(FAKE_CATALOG.preferences);
    const known = new Set(COMMANDS.find((c) => c.words[0] === "check")!.params.find((p) => p.name === "preference")!.enum!);
    for (const [name, text] of Object.entries(TEXTS)) {
      for (const m of text.matchAll(/--preference[: ]+([a-z_]+(?:, [a-z_]+)*(?:,? or [a-z_]+)?)/g)) {
        const words = m[1]!.split(/,? or |, /).filter((w) => known.has(w));
        for (const w of words) expect(offered.has(w), `${name}: --preference ${w}`).toBe(true);
      }
    }
  });
});

describe("the MCP instructions and tool texts name tools and arguments the server has (G40)", () => {
  const tools = Object.fromEntries((toolList() as { name: string; inputSchema: { properties: Record<string, { enum?: string[] }> } }[]).map((t) => [t.name, t]));

  test("every rightnow_ tool they name is served, with arguments its schema takes", () => {
    const texts = [INSTRUCTIONS, JSON.stringify(toolList())];
    for (const text of texts) {
      for (const m of text.matchAll(/\brightnow_[a-z_]+/g)) {
        const name = m[0].replace(/_+$/, "");
        if (name === "rightnow") continue;
        expect(tools[name], name).toBeDefined();
      }
    }
    for (const m of INSTRUCTIONS.matchAll(/\b(rightnow_[a-z_]+) \{([^}]*)\}/g)) {
      const tool = tools[m[1]!]!;
      for (const part of m[2]!.split(",").map((s) => s.trim())) {
        const [key, value] = part.split(":") as [string, string | undefined];
        expect(tool.inputSchema.properties[key], `${m[1]} {${key}}`).toBeDefined();
        const allowed = tool.inputSchema.properties[key]!.enum;
        const v = value?.replace(/"/g, "");
        if (allowed && v !== undefined) expect(allowed, `${m[1]} {${part}}`).toContain(v);
      }
    }
  });

  test("they name the order's tools, so an agent that reads only MCP finds the whole journey", () => {
    for (const name of ["rightnow_catalog", "rightnow_check", "rightnow_optimize", "rightnow_withdraw", "rightnow_stop", "rightnow_deploy", "rightnow_bench", "rightnow_detect", "rightnow_guide"]) {
      expect(INSTRUCTIONS, name).toContain(name);
    }
  });
});

describe("what the guide says of a result matches what the command answers (G40)", () => {
  test("doctor's os and gpu checks are read by their result, fail, the word doctor answers", () => {
    expect(gradeOf({ id: "os", state: "false", value: "win32", why: "" }, true, 0)).toBe("fail");
    expect(gradeOf({ id: "gpu", state: "false", value: null, why: "" }, true, 0)).toBe("fail");
    for (const [name, text] of Object.entries(TEXTS)) expect(text, name).not.toMatch(/check reads false/);
    for (const name of ["guide", "agent_prompt"]) expect(TEXTS[name], name).toContain("the check in data.checks with id os or gpu has result fail");
  });

  test("wherever yours today is sent, the GPUs it was measured on go with it", () => {
    for (const [name, text] of Object.entries(TEXTS)) {
      if (/yours-today/.test(text)) expect(text, name).toMatch(/today-gpu/);
    }
  });

  test("the guide and the instructions say when a trace helps, in the same words", () => {
    const line = "A trace is optional: it sets the prompt and answer lengths the run measures (its medians), and its arrival times are not used.";
    expect(GUIDE).toContain(line);
    expect(INSTRUCTIONS).toContain(line);
    expect(INSTRUCTIONS).not.toContain("a pass-through recorder the client is pointed at for a while");
  });
});
