import { describe, expect, test } from "bun:test";
import { agentContinuePromptTemplate, agentPromptTemplate, agentReviewPromptTemplate } from "../scripts/agent-prompt.ts";
import { buildCatalog } from "../scripts/catalog.ts";
import { scanFigures } from "../scripts/words.mjs";
import { GUIDE, START_PROMPT } from "../src/agent/text.ts";
import { COMMANDS, type Command } from "../src/commands.ts";
import { toError } from "../src/api/client.ts";
import { ERRORS } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";
import { VERSION } from "../src/core/version.ts";
import { VERIFY_POLL_S } from "../src/kit/deploy.ts";
import { gradeOf } from "../src/machine/doctor.ts";
import { INSTRUCTIONS, MCP_RUN_WAIT_MAX_S, toolList } from "../src/mcp.ts";
import { OUTCOME_EXIT, outcomeOf, type Waited } from "../src/remote.ts";
import { skillBody } from "../src/setup/agent.ts";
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

describe("the GPU-safety question before --allow-unread-gpus (U1)", () => {
  // A yes must mean the GPUs are free. The question asked before was whether an engine serves on them, where a yes meant
  // busy GPUs and still ran the line. Every text asks the one question in the same words, runs the line only on a clear
  // yes, and stops on a no or an unsure answer.
  const QUESTION = '"Are these GPUs idle, with no engine or server running on them?"';
  const asked = {
    guide: GUIDE,
    agent_prompt: TEXTS.agent_prompt!,
    instructions: INSTRUCTIONS,
    gpu_unread_next: ERRORS.gpu_unread.next,
  };

  test("each text that names the flag asks whether the GPUs are idle, and never whether an engine serves", () => {
    for (const [name, text] of Object.entries(asked)) {
      expect(text, name).toContain(QUESTION);
      expect(text, name).toMatch(/[Oo]nly on (their|my) clear yes/);
      expect(text, name).toMatch(/(they say|I say) no or (are|am) not sure, stop/);
      expect(text, name).not.toMatch(/whether an engine serves/);
    }
    // The guide asks it at both places a gpu_unread ends: the deploy loop (step 8) and warm or verify (step 10).
    expect(GUIDE.split(QUESTION).length - 1).toBe(2);
    for (const [name, text] of Object.entries(TEXTS)) expect(text, name).not.toMatch(/whether an engine serves on (these|the|this machine's) GPUs/);
  });

  test("a person in a terminal reads the same condition before the flag", () => {
    expect(ERRORS.gpu_unread.say).toContain("Pass --allow-unread-gpus only when no engine or server runs on them.");
    expect(ERRORS.gpu_unread.say).not.toContain("to start anyway");
  });
});

describe("a reason RightNow names stops that GPU type with nothing asked, and a model that already has a run is followed (U8b, U01)", () => {
  test("the guide, the prompt and the MCP instructions show the reason, ask only on a type that starts, and follow an open run instead of a second one", () => {
    for (const [name, text] of Object.entries({ guide: GUIDE, instructions: INSTRUCTIONS })) {
      // A reason RightNow names for a GPU type: nothing was asked, the reason is shown, and a run is asked only where one starts.
      expect(text, name).toContain("When check names a reason a GPU type does not start (data.not_yet, or a candidate's not_yet), nothing was asked: show the person the reason and what to change");
      expect(text, name).toMatch(/only for a type that starts, and stop when none does\./);
      // Only a fact of the model or the GPUs ends a check, said with what to change.
      expect(text, name).toContain("If data.reach reads cannot_run, the model or the GPUs do not allow the run: tell the person why (data.why) and what to change");
      expect(text, name).toContain("data.open_order_id is set, or");
      expect(text, name).toContain("request_open_exists, that model already has a run: follow it with");
      // A run optimize was not given: the reason is shown and the agent stops, with no page that sends the same ask elsewhere.
      expect(text, name).toContain("If it ends with error.code not_yet, nothing was asked or charged: show the person the reason error.hint names, and stop.");
    }
    expect(START_PROMPT).toContain("If check names a reason a GPU type does not start, nothing was asked: show me the reason. Ask about a run only on a type that starts, and stop when none does.");
    // In the instructions both rules come before the person's yes and the order call: each is there, then it is first.
    const yes = INSTRUCTIONS.indexOf("Only after their yes, call rightnow_optimize");
    for (const rule of ["(data.not_yet, or a candidate's not_yet)", "data.open_order_id is set"]) {
      expect(INSTRUCTIONS.indexOf(rule), rule).toBeGreaterThan(-1);
      expect(INSTRUCTIONS.indexOf(rule), rule).toBeLessThan(yes);
    }
  });

  test("no agent text says every model starts, sends a refused run on to the console, or names a fit check, one_job_closed, a lapsed quote or an email", () => {
    for (const [name, text] of Object.entries({ ...TEXTS, skill: skillBody(), json_flag: catalog.json_flag })) {
      expect(text, name).not.toMatch(/every model starts|continue this run|one_job_closed|fit check|quote ended|an email says|one email comes/i);
    }
    // Nor does a command's summary, a flag's description or a code's words name a fit check.
    const words = [...Object.values(ERRORS).flatMap((e) => [e.meaning, e.next, e.say]), ...COMMANDS.flatMap((c) => [c.summary, ...c.params.map((p) => p.description)])].join("\n");
    expect(words).not.toMatch(/fit check/i);
  });

  test("Yours today names the engine it was measured on with its own flags, and the kit's engine only when the person names it (U22)", () => {
    expect(GUIDE).toContain("--today-engine ENGINE --today-engine-version VERSION` when you measured");
    expect(GUIDE).toContain("Add `--engine ENGINE` only when the person names the engine the kit is for.");
    expect(INSTRUCTIONS).toContain("today-engine and today-engine-version (as rightnow_detect read them) when you measured. Give engine only when the person names the engine the kit is for.");
    for (const [name, text] of Object.entries(TEXTS)) {
      if (/yours-today/.test(text)) expect(text, name).toMatch(/today-engine/);
      expect(text, name).not.toMatch(/--yours-today[^.]*--engine ENGINE/);
    }
  });

  test("no agent text holds a level, a quote step or a line of the price, and each names At most as the one figure", () => {
    for (const [name, text] of Object.entries({ ...TEXTS, skill: skillBody() })) {
      expect(text, name).not.toMatch(/\binstant\b|\bassisted\b|reads not yet|order nothing|notify me|contact us|work fee|price lines|own quote|the quote\b|\ban hour\b/i);
    }
    for (const name of ["guide", "prompt", "instructions"]) expect(TEXTS[name], name).toContain("At most");
    // The codes' next and say lines, and every command's own summary, hold none of them either.
    const words = [...Object.values(ERRORS).flatMap((e) => [e.meaning, e.next, e.say]), ...COMMANDS.flatMap((c) => [c.summary, ...c.params.map((p) => p.description)])].join("\n");
    expect(words).not.toMatch(/\binstant\b|\bassisted\b|\bNot yet\b|order nothing|free check\b|work fee|own quote|checks the quote|checks its quote|the Authorize\b(?! page)/);
  });
});

describe("every text that leads to an order starts with the sign-in that may order (S5/U8a)", () => {
  test("its first sign-in is login --request, so the owner approves once before the first order", () => {
    let ordering = 0;
    for (const [name, text] of Object.entries(TEXTS)) {
      if (!/rightnow optimize|rightnow_optimize/.test(text)) continue;
      ordering++;
      const first = text.match(/rightnow login[^\n]*|rightnow_login[^\n]*/)?.[0] ?? "";
      expect(first, name).toMatch(/^(rightnow login --request|rightnow_login \{request:true\})/);
    }
    // The guide, the prompt a person pastes and the MCP instructions all lead to an order.
    expect(ordering).toBe(3);
  });
});

describe("the serve line is offered only where the CLI's own verify says it counts", () => {
  test("guide step 11 and the MCP instructions offer it only when the latest verify lists rightnow_kit_serve in next", () => {
    const step11 = GUIDE.slice(GUIDE.indexOf("## 11."), GUIDE.indexOf("## The report"));
    expect(step11).toContain("Offer the serve line only when the latest `rightnow kit verify KIT --last --json` result, read after the send, lists rightnow_kit_serve in next.");
    expect(step11).toContain("Otherwise show the person why it did not pass: data.priced.missing, data.verdict, data.program.verdict and data.serve_withheld.");
    // The program's verdict alone is never the gate: a load not measured, or RightNow's no on the numbers sent, holds it back.
    expect(step11).not.toMatch(/Only if the verify ended with ok true and data\.program\.verdict reads verified/);
    expect(INSTRUCTIONS).toContain("Offer the serve line only when the latest rightnow_kit_verify result lists rightnow_kit_serve in next. Otherwise show the person why it did not pass");
  });
});

describe("one waiting rule for a run's end, in every text that names the wait", () => {
  // The texts an agent waits by: a background wait takes the run's own default time, and a wait in the foreground (no
  // background task, or over MCP) stops after at most 10 minutes in all, then ends the turn with the run's page.
  const waits: Record<string, string> = {
    guide: GUIDE,
    prompt: START_PROMPT,
    skill: skillBody(),
    instructions: INSTRUCTIONS,
    agent_continue_prompt: TEXTS.agent_continue_prompt!,
  };

  test("a background wait names no time limit of its own, and a foreground one is --timeout 300 twice: 10 minutes in all", () => {
    expect(2 * 300).toBe(MCP_RUN_WAIT_MAX_S);
    for (const [name, text] of Object.entries(waits)) {
      expect(text, name).toContain("10 minutes in all");
      expect(text, name).not.toMatch(/86400|86 400|24 hours/);
      for (const m of text.matchAll(/--wait --until done((?: --[a-z-]+(?: [0-9]+)?)*)/g)) {
        const timeout = /--timeout ([0-9]+)/.exec(m[1]!)?.[1];
        if (timeout !== undefined) expect(timeout, `${name}: ${m[0]}`).toBe("300");
      }
    }
    // Over MCP the same bound, with no call left to run without end.
    expect(INSTRUCTIONS).toMatch(/until:"done"\} again while data\.settled is false, for at most 10 minutes in all/);
    expect(GUIDE).toMatch(/Over MCP[^\n]*for at most 10 minutes in all/);
  });

  test("every 'wait again' keeps the foreground bound: the guide's step 6, the pasted prompt's exit codes and each MCP wait", () => {
    const step6 = GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7."));
    const again = [...step6.matchAll(/(?:Then run|Run) the same (?:wait|command) again([^.]*)\./g)];
    expect(again.length).toBeGreaterThanOrEqual(4);
    for (const m of again) expect(m[0]).toContain("(in the foreground, only within the 10 minutes in all");
    // The prompt a person pastes: an exit that says to start the wait again names the same bound.
    const exits = START_PROMPT.split("\n").find((l) => l.startsWith("6. "))!;
    for (const code of ["6", "7"]) expect(exits.slice(exits.indexOf(` ${code} `), exits.indexOf(")", exits.indexOf(` ${code} `))), code).toContain("in the foreground only within the 10 minutes below");
    // Over MCP each run wait that calls again names the same bound, the first one too.
    const calls = INSTRUCTIONS.split(/\.\s+(?=[A-Z])/).filter((s) => s.includes("rightnow_run") && s.includes("again while data."));
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const s of calls) expect(s).toContain("for at most 10 minutes in all");
    const wait = (toolList() as { name: string; inputSchema: { properties: Record<string, { description?: string }> } }[]).find((t) => t.name === "rightnow_run")!.inputSchema.properties.wait!.description!;
    expect(wait).toContain("call it again, for at most 10 minutes in all");
  });

  test("the guide promises no line on the run page that a running run does not show", () => {
    expect(GUIDE).not.toContain("pasting the line from the run page");
    expect(GUIDE).toContain("any new session runs the same wait line to go on");
  });

  test("while deploy verifies, every deploy loop waits data.poll_after_s between runs, the number deploy answers", () => {
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    expect(step8).toContain("data.poll_after_s");
    for (const name of ["agent_prompt", "agent_continue_prompt"]) {
      const loop = TEXTS[name]!.split("\n").find((l) => l.includes("While it reads verifying"))!;
      expect(loop, name).toContain(`wait data.poll_after_s seconds between runs (sleep ${VERIFY_POLL_S})`);
    }
  });
});

describe("a deploy that did not verify is never reported as verified", () => {
  test("each deploy loop names data.why for not_verified and never calls it verified", () => {
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    const loops: Record<string, string> = {
      guide: step8,
      agent_prompt: TEXTS.agent_prompt!,
      agent_continue_prompt: TEXTS.agent_continue_prompt!,
    };
    for (const [name, text] of Object.entries(loops)) {
      const sentence = text.slice(text.indexOf("not_verified"), text.indexOf("not_verified") + 400);
      expect(sentence, name).toContain("data.why");
      expect(sentence, name).toMatch(/[Nn]ever call it verified/);
      expect(text, name).not.toMatch(/tell (the person|me) data\.verdict/);
    }
    // The reasons deploy gives, each with the field that says more.
    for (const word of ["server_differs", "data.server_verdict", "priced_load_missing", "data.missing_loads", "gpu_differs"]) expect(step8, word).toContain(word);
  });

  test("the guide says the numbers were sent only when data.posted says so, and its report reads both", () => {
    expect(GUIDE).not.toContain("so the run page reads verified on their GPUs");
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    expect(step8).toContain("data.posted");
    const report = GUIDE.slice(GUIDE.indexOf("## The report"));
    expect(report).toContain("data.state with data.why");
    expect(report).toContain("data.posted");
  });
});

describe("the GPU machine signs in with what it needs, and a new sign-in code is always shown", () => {
  test("guide step 7 signs the GPU machine in with plain login, never --request", () => {
    const step7 = GUIDE.slice(GUIDE.indexOf("## 7."), GUIDE.indexOf("## 8."));
    expect(step7).toContain("`rightnow login --json`");
    expect(step7).not.toMatch(/login --request|as in step 2 \(over SSH/);
  });

  test("the show-once rule keys on the sign-in code too, in the guide and the MCP instructions", () => {
    for (const [name, text] of Object.entries({ guide: GUIDE, instructions: INSTRUCTIONS })) {
      expect(text, name).toContain("the same data.step.code, human.link and human.code you already showed");
      expect(text, name).toContain("a new sign-in code is always shown");
    }
  });

  test("each published prompt waits on a sign-in with the result's own wait_command, never a line it rebuilds", () => {
    for (const name of ["agent_prompt", "agent_review_prompt", "agent_continue_prompt"]) {
      const text = TEXTS[name]!;
      expect(text, name).toContain("run human.wait_command until data.state reads signed_in");
      expect(text, name).not.toMatch(/login --wait/);
    }
  });
});

describe("after install, rightnow is called by the full path the installer printed", () => {
  test("the guide, the pasted prompt, every published prompt and the skill say so for every command, found on PATH or not", () => {
    const texts = {
      guide: GUIDE,
      prompt: START_PROMPT,
      agent_prompt: TEXTS.agent_prompt!,
      agent_review_prompt: TEXTS.agent_review_prompt!,
      agent_continue_prompt: TEXTS.agent_continue_prompt!,
      skill: skillBody(),
      skill_by_path: skillBody(VERSION, "/opt/rn/bin/rightnow"),
    };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).toMatch(/by (?:the full path (?:the|its) installer printed|its full path, `[^`]+`), for every command/);
      expect(text, name).not.toMatch(/(?:is|still) not found, call it/);
    }
  });

  test("the skill setup writes names the full path of the CLI that wrote it, since the agent that reads it never saw the installer", () => {
    expect(skillBody(VERSION, "/opt/rn/bin/rightnow")).toContain("Call rightnow by its full path, `/opt/rn/bin/rightnow`, for every command, even when rightnow is found on PATH: an older rightnow may come first there.");
    // A path a shell would split is quoted as the CLI's own next lines quote it.
    expect(skillBody(VERSION, "/opt/my tools/rightnow")).toContain("by its full path, `'/opt/my tools/rightnow'`, for every command");
    // Run as the npm command (no path of its own to name), the skill keeps the installer's sentence.
    expect(skillBody(VERSION, "rightnow")).toContain("Call rightnow by the full path its installer printed, for every command");
  });
});

describe("what the wait for the end's exit code means, in every text that names it", () => {
  // Each text an agent reads the exit code of `rightnow run RUN --wait --until done` by: the guide's step 6, the pasted
  // prompt's step 6 and the skill's step 2.
  const rules: Record<string, string> = {
    guide: GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7.")),
    prompt: START_PROMPT.split("\n").find((l) => l.startsWith("6. "))!,
    skill: skillBody().split("\n").find((l) => l.startsWith("2. "))!,
  };
  /** The exit code an exit's name ends with, as a number. */
  const exitOf = (name: keyof typeof EXIT): number => EXIT[name];
  /** Where a text starts to read one exit code ("- 6: " in the guide's list, ", 6 " in a line), or null. */
  const markOf = (text: string, code: number): RegExpExecArray | null => new RegExp(`(?:^- |[:,] )${code}:? (?=[a-z])`, "m").exec(text);
  /** What a text says of one exit code: from its mark to the next exit's mark, the end of its bullet or of the list. */
  function said(text: string, code: number): string {
    const at = markOf(text, code);
    if (at === null) return "";
    const rest = text.slice(at.index + at[0].length);
    const end = rest.search(/\n|, [0-9]+ (?=[a-z])|\. With(?:out)? (?:a|no) background task/);
    return end === -1 ? rest : rest.slice(0, end);
  }
  /** A wait that ran to its time limit on a run that reads `data`. */
  const waited = (data: Partial<Waited["data"]>): Waited => {
    const base = { id: "run_x", order: null, state: "measuring", kit_state: "locked", result: null, trace: null, kit: null } as unknown as Waited["data"];
    return { data: { ...base, ...data } as Waited["data"], changed: true, previous_state: "measuring", waited_s: 5, settled: false };
  };
  const ERROR_FIRST = "When ok is false, read error.code and its hint first: an exit code names an outcome only when data.outcome is set.";

  test("an error is read before the exit code, which names an outcome only when data.outcome is set, and 4 and 5 are named", () => {
    // An error during the wait ends with its own exit code, and some are an outcome's too: an account on hold or an older
    // CLI ends 3, as no gain does, and a fault inside the CLI ends 1, as a failed run does.
    expect(exitOf(ERRORS.account_held.exit)).toBe(exitOf(OUTCOME_EXIT.no_gain));
    expect(exitOf(ERRORS.cli_outdated.exit)).toBe(exitOf(OUTCOME_EXIT.no_gain));
    expect(exitOf(ERRORS.internal.exit)).toBe(exitOf(OUTCOME_EXIT.failed));
    // A sign-in that ended or a run this workspace does not have ends with an exit no outcome takes.
    const outcomes = new Set(Object.values(OUTCOME_EXIT).map(exitOf));
    const auth = exitOf(ERRORS.signed_out.exit);
    const missing = exitOf(ERRORS.not_found.exit);
    for (const code of [auth, missing]) expect(outcomes.has(code)).toBe(false);
    const named = `Exit ${auth} means this machine is not signed in, and ${missing} that the run is not in this workspace: follow the error's hint.`;
    for (const name of ["guide", "prompt"]) {
      const text = rules[name]!;
      const first = text.indexOf(ERROR_FIRST);
      expect(first, name).toBeGreaterThan(-1);
      // The error is read before any outcome: the rule and the two named exits come before the list's first exit.
      const list = markOf(text, EXIT.ok);
      expect(list, name).not.toBeNull();
      expect(text.slice(first, list!.index), name).toContain(named);
      // The release's figure scan reads no exit code here as a price or a gain.
      expect(scanFigures(text), name).toEqual([]);
    }
    // The skill's line says it in the same words once it names the rule.
    if (rules.skill!.includes("When ok is false")) expect(rules.skill).toContain(ERROR_FIRST);
  });

  test("exit 6 is the run's own payment or Start, or a kit payment that clears: a step is shown only with a human block", () => {
    // The same exit ends a wait on the person's step for the run and on a kit payment that is clearing, which is nobody's.
    const six = exitOf(OUTCOME_EXIT.payment);
    expect(outcomeOf(waited({ state: "waiting", waiting_on: "payment", step: { code: "pay_run", who: "owner", until_utc: null } } as Partial<Waited["data"]>))).toBe("payment");
    expect(outcomeOf(waited({ state: "confirmed", kit_state: "payment_pending", step: { code: "kit_clearing", who: "timer", until_utc: null } } as Partial<Waited["data"]>))).toBe("payment");
    for (const name of ["guide", "prompt"]) {
      const words = said(rules[name]!, six);
      expect(words, name).toContain("human block");
      expect(words, name).toMatch(/the payment is clearing and nothing is (?:theirs|mine) to do/);
      expect(words, name).not.toMatch(/^a step of (?:mine|the person's) waits/);
    }
    // In the pasted prompt, 6 is never only the kit's: the run's own payment or Start ends the wait with it too.
    expect(said(rules.prompt!, six)).toMatch(/^the run waits on me or on a payment \(show me the human block's say sentence and link when there is one/);
  });

  test("exit 7 waits the pause RightNow asked for, else a minute after a quick end, before the same wait again", () => {
    // A wait that reached its time limit, RightNow out of reach and RightNow asking to wait all end 7. Only the last
    // names its pause, in error.data.retry_after_s.
    const seven = exitOf(OUTCOME_EXIT.timeout);
    for (const code of ["network", "rate_limited"] as const) expect(exitOf(ERRORS[code].exit), code).toBe(seven);
    expect(ERRORS.rate_limited.next).toContain("error.data.retry_after_s");
    for (const [name, text] of Object.entries(rules)) {
      const words = said(text, seven);
      for (const part of ["error.data.retry_after_s", "when it is set", "sleep 60", "under 60 seconds"]) expect(words, `${name}: ${part}`).toContain(part);
    }
  });

  test("the deploy prompt shows an unopened kit's human block only when there is one, and waits with next[0], as the code says", () => {
    // While a kit's payment clears, the pull's refusal has no human block: nothing is the person's to do.
    const clearing = toError(402, { error: { code: "payment_not_cleared", data: { kit_lock: "clearing" } } }, "/optimizations/run_clear001/kit");
    expect([clearing.code, clearing.human]).toEqual(["payment_not_cleared", undefined]);
    expect(clearing.next?.length).toBe(1);
    expect(ERRORS.payment_not_cleared.next).toContain("Show the person its human block when there is one");
    expect(ERRORS.payment_not_cleared.next).toContain("run next[0] (the wait line)");
    const line = TEXTS.agent_prompt!.split("\n").find((l) => l.includes("payment_not_cleared"))!;
    const rule = line.slice(line.indexOf("If it ends with error.code payment_not_cleared"));
    expect(rule).toContain("its human block when there is one");
    expect(rule).toContain("run next[0], the wait line,");
    expect(rule).not.toContain("its wait_command");
  });
});

describe("what serves on the person's GPUs is theirs: a free_gpus block and a switch (U23)", () => {
  test("the deploy line runs again only once the person says what serves there is stopped, never in a loop", () => {
    const texts: Record<string, string> = { guide: GUIDE, instructions: INSTRUCTIONS, json_flag: catalog.json_flag, agent_prompt: TEXTS.agent_prompt!, prompt: START_PROMPT };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).toMatch(/free_gpus|needs_free_gpu/);
      expect(text, name).toMatch(/(?:says|say) (?:what serves[^.]*|it) is stopped/);
    }
    for (const name of ["guide", "instructions", "json_flag", "agent_prompt"]) expect(texts[name], name).toContain("never in a loop");
    expect(ERRORS.needs_free_gpu.next).toContain("Once they say it is stopped");
    // The guide's deploy loop names it beside its other exit 8 ends, and the deploy prompt beside kit_os.
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    expect(step8).toContain("Exit 8 with error.code needs_free_gpu");
    expect(TEXTS.agent_prompt).toContain("Exit 8 with error.code needs_free_gpu");
  });

  test("when the kit needs every GPU here, the guide and the deploy prompt read its lines as a switch, and the question says so", () => {
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    for (const word of ["data.switch", "machine_gpus", "stop_serving", "start_kit", "move_traffic", "roll_back"]) expect(step8, word).toContain(word);
    const step11 = GUIDE.slice(GUIDE.indexOf("## 11."), GUIDE.indexOf("## The report"));
    expect(step11).toContain("When data.switch is true, ask instead");
    expect(TEXTS.agent_prompt).toContain("When data.switch is true, the kit needs every GPU here");
    // The Never lines ask whether to start the kit on its port, true of a start beside and of a switch alike.
    expect(START_PROMPT).toContain("ask me in its own message whether to start the kit on its port");
  });

  test("as root on a host the start line is start_here: the guide and the deploy prompt name it, and say it keeps no stop record", () => {
    // deploy names its start line start_here when it runs as root outside a container (kit/deploy.ts): a text that
    // names only Start beside and start_kit leaves an agent with a line it cannot place.
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    const step11 = GUIDE.slice(GUIDE.indexOf("## 11."), GUIDE.indexOf("## The report"));
    for (const [name, text] of [["step 8", step8], ["step 11", step11], ["agent_prompt", TEXTS.agent_prompt!]] as const) {
      expect(text, name).toContain("start_here");
      expect(text, name).toContain("as root on a host");
    }
    expect(step8).toContain("no stop record");
    expect(step11).toContain("A start_here line keeps no stop record");
  });
});

describe("where the run is measured and where the kit runs (U04, U27)", () => {
  test("with no engine serving here, the guide asks the production GPUs and proposes none, and promises nothing of personal", () => {
    const step3 = GUIDE.slice(GUIDE.indexOf("## 3."), GUIDE.indexOf("## 4."));
    expect(step3).toContain("When detect finds no engine serving here, ask the person which GPU type and count their production serving runs on");
    expect(step3).toContain("Never propose a type yourself.");
    expect(step3).toContain("promise nothing and ask RightNow for nothing");
    expect(START_PROMPT).toContain("This machine is only a clue.");
  });

  test("the GPU machine is this one when doctor's os and gpu checks pass here, else the Linux machine with the kit's GPUs", () => {
    const step7 = GUIDE.slice(GUIDE.indexOf("## 7."), GUIDE.indexOf("## 8."));
    expect(step7).toContain("that machine is the one: go on to step 8 there");
    expect(step7).toContain("Else ask the person for the Linux machine with the kit's GPUs");
    const last = START_PROMPT.split("\n").find((l) => l.startsWith("7. "))!;
    expect(last).toContain("this one when rightnow doctor --json passes its os and gpu checks here and its GPUs are the kit's type, else ask me for the Linux machine with the kit's GPUs");
    // The pasted prompt wins over the guide: it keeps the guide's GPU type condition too.
    expect(step7).toContain("and its GPUs are the kit's type, that machine is the one");
  });

  test("the run is asked only on the GPU types that start, in the pasted prompt, the guide and the MCP instructions", () => {
    const step5 = START_PROMPT.split("\n").find((l) => l.startsWith("5. "))!;
    expect(step5).toContain("run rightnow optimize with the check's model and flags, keeping only the GPU types that start");
    expect(GUIDE.slice(GUIDE.indexOf("## 5."), GUIDE.indexOf("## 6."))).toContain("and only GPU types that start");
    expect(INSTRUCTIONS).toContain("call rightnow_optimize with exactly the arguments the check had, keeping only the GPU types that start");
  });
});

describe("a run's result in an agent's words: identical only on RightNow's yes, a pair of rates only on the gain's basis", () => {
  test("the pasted prompt, the guide and the review say identical only when data.result.identical_on_tested is true, and never bit-identical", () => {
    const step7 = START_PROMPT.split("\n").find((l) => l.startsWith("7. "))!;
    const step6 = GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7."));
    const review = TEXTS.agent_review_prompt!;
    for (const [name, text] of [["prompt", step7], ["guide", step6], ["agent_review_prompt", review]] as const) {
      expect(text, name).toContain("Say identical outputs on the tested requests only when data.result.identical_on_tested is true");
      expect(text, name).toContain("data.result.best when it is there");
      expect(text, name).toMatch(/[Ww]ithout it, show no pair of rates/);
    }
    for (const [name, text] of [["prompt", step7], ["guide", step6]] as const) {
      expect(text, name).toContain("a tiny difference on the tested requests when data.result.grade is tiny");
    }
    expect(step6).toContain("and then add: Identical means each tested answer had the same tokens as stock and ended at the same point.");
    // One rule for a held result, in one closed member every run read hands on (data.under_review).
    expect(step6).toContain("When data.under_review is true, the result is under review: say no gain, kit or outputs of it.");
    expect(step7).toContain("Call nothing a gain unless its state reads confirmed, and when data.under_review is true name no gain, kit or outputs: the result is under review.");
    expect(review).toContain("When data.under_review is true, the result is under review: name no gain, kit or outputs of it.");
    for (const [name, text] of [["prompt", step7], ["guide", step6], ["agent_review_prompt", review]] as const) {
      expect(text, name).not.toMatch(/data\.step\.code (reads|is not) held|data\.waiting_on reads review/);
    }
    for (const [name, text] of Object.entries(TEXTS)) {
      expect(text, name).not.toMatch(/bit-identical|bit for bit|answers identical to stock|data\.result\.headline \(stock beside/i);
    }
  });
});
