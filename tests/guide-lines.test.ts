import { describe, expect, test } from "bun:test";
import { agentContinuePromptTemplate, agentPromptTemplate, agentReviewPromptTemplate } from "../scripts/agent-prompt.ts";
import { buildCatalog } from "../scripts/catalog.ts";
import { scanFigures } from "../scripts/words.mjs";
import { CLI_PATH, GUIDE, GUIDE_STEPS, LOCAL_GUIDE, MCP_GUIDE, MCP_PAGE, NEVER, PAGE, pathStep, SHORT_PROMPT, START_PROMPT, WEB_GUIDE } from "../src/agent/text.ts";
import { part as ownGuide } from "../src/own/guide.ts";
import { guideRequest } from "../src/agent/mcp-guide.ts";
import { COMMANDS, find, type Command } from "../src/commands.ts";
import { bool, num, only, parse, req } from "../src/core/args.ts";
import { positional } from "../src/core/files.ts";
import type { Verified } from "../src/kit/run.ts";
import type { Updated } from "../src/kit/update.ts";
import { toError } from "../src/api/client.ts";
import { ERRORS } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";
import type { Human } from "../src/core/output.ts";
import { VERSION } from "../src/core/version.ts";
import { VERIFY_POLL_S } from "../src/kit/deploy.ts";
import { gradeOf, type Report } from "../src/machine/doctor.ts";
import { INSTRUCTIONS, MCP_RUN_WAIT_MAX_S, toolList } from "../src/mcp.ts";
import { OUTCOME_EXIT, outcomeOf, type CheckData, type RunData, type Waited } from "../src/remote.ts";
import { skillBody } from "../src/setup/agent.ts";
import { FAKE_CATALOG } from "./fake-api.ts";
import { START_WAY } from "./start-way.ts";

/**
 * The guide, the prompt a person pastes, the published prompts and the MCP instructions name commands, flags, closed
 * words and tools. Each one must be what this CLI has today, so an agent that follows the words never reaches for a
 * flag, a value or a tool that is not there (G40). Every line is read from the texts themselves, never typed here.
 */

const catalog = buildCatalog();
const TEXTS: Record<string, string> = {
  guide: GUIDE,
  prompt: START_WAY,
  agent_prompt: agentPromptTemplate(catalog),
  agent_review_prompt: agentReviewPromptTemplate(catalog),
  agent_continue_prompt: agentContinuePromptTemplate(catalog),
  instructions: INSTRUCTIONS,
};

// Read the rendered parts, including the catalogue's expanded prompts. Deployment
// has its own command builder and tests. No example is ever dispatched.
const parts: Record<string, string> = {
  GUIDE, MCP_GUIDE, PAGE, MCP_PAGE, LOCAL_GUIDE, NEVER, own: ownGuide(),
  web: catalog.agent_guide, start: catalog.agent_start_prompt, short: catalog.agent_short_prompt,
  review: catalog.agent_review_prompt, resume: catalog.agent_continue_prompt,
};
for (let n = 1; n <= GUIDE_STEPS; n++) {
  parts["path " + n] = pathStep(n)!;
  parts["MCP path " + n] = pathStep(n, true)!;
}

// Backticks delimit whole commands. Some shared prose uses plain lines ending
// in --json, including prepare after the selected executable's full path.
const examples = /`(rightnow [^`\n]+)`|\b((?:rightnow [a-zA-Z-]+|prepare ORG\/NAME)(?: [\w/=-]+)*? --json)\b/g;

function readExample(line: string) {
  const argv = line.replace(/^rightnow /, "").replace(/^COMMAND /, "kit verify ").split(/\s+/);
  const hit = find(argv);
  // main.ts handles the MCP launcher outside the ordinary command table.
  const name = hit?.cmd.words.join(" ") ?? (argv[0] === "mcp" ? "mcp" : undefined);
  const command = catalog.commands.find(c => c.name === name);
  if (!command) throw new Error("Unknown command");
  const p = parse(argv, new Set(["help", "json", ...(hit?.cmd.booleans ?? [])]), hit?.cmd.short);
  const flags = command.params.filter(f => !f.positional);
  only(p, flags.map(f => f.name));
  bool(p, "json");
  const help = bool(p, "help");
  expect(p.rest).toEqual([]);
  const used = command.words.length;
  const arg = command.params.find(f => f.positional);
  if (!help && arg && (arg.required || p.words.length > used)) {
    const value = positional(p, used, arg.name);
    expect(argv[used]).toBe(value);
    if (arg.enum) expect(arg.enum).toContain(value);
  } else expect(p.words).toEqual(command.words);
  for (const f of flags) {
    if (!p.flags.has(f.name) && (help || !f.required)) continue;
    if (f.type === "boolean") {
      expect(bool(p, f.name)).toBe(true);
      continue;
    }
    const value = req(p, f.name, f.description);
    if (f.enum) expect(f.enum).toContain(value);
    if (f.type === "number" && value !== "N") {
      const range = hit?.cmd.params.find(x => x.name === f.name)?.numeric;
      const n = num(p, f.name, range?.minimum ?? 0, range?.maximum ?? Number.MAX_SAFE_INTEGER);
      if (range?.integer) expect(Number.isInteger(n)).toBe(true);
    }
  }
}

test("all guide and prompt examples parse with the CLI and supply the catalogue's arguments", () => {
  for (const [part, text] of Object.entries(parts)) {
    const lines = new Set([...text.matchAll(examples)].map(m => m[1] ?? m[2]!));
    expect(lines.size, part).toBeGreaterThan(0);
    for (const line of lines) expect(() => readExample(line), part + ": " + line).not.toThrow();
  }
});

type Shape = { properties?: Record<string, Shape>; items?: Shape; oneOf?: Shape[] };

function collectPaths(paths: Set<string>, schema: Shape, prefix = "") {
  for (const [name, member] of Object.entries(schema.properties ?? {})) {
    const path = prefix ? prefix + "." + name : name;
    paths.add(path);
    collectPaths(paths, member, path);
  }
  if (schema.items) collectPaths(paths, schema.items, prefix + "[]");
  for (const variant of schema.oneOf ?? []) collectPaths(paths, variant, prefix);
}

// result-schema.ts describes main fields, not every emitted variant. Keep the
// missing paths local to their command, type checked where it exports a result.
type Field<T> = { [K in keyof T & string]: K | `${K}.${keyof NonNullable<T[K]> & string}` }[keyof T & string];
const extra: Record<string, string[]> = {
  guide: ["never"], // commands.ts, first page and step 1
  doctor: ["gpu", "own_run", "own_run.says", "own_python", "own_python.says"] satisfies Field<Report>[],
  whoami: ["kit_key.run"],
  catalog: ["focus_offered", "next_step"],
  check: [
    ...(["goal_says", "declined_reason", "answers.stands", "earlier.kit", "not_yet", "sizes.kit_says"] satisfies Field<CheckData>[]),
    "unconfirmed_fits", "yours_today_loads", "record.says",
  ],
  bench: ["ask", "agreed"],
  "trace import": ["fields"],
  run: [
    ...(["agent_end", "end_name", "focus_reached", "held_at", "hf_revision", "kit.kit_id", "kit_not_taken", "live.money",
      "money_note", "one_job.cost", "result.end", "result.headline", "result.identical_on_tested", "run_url",
      "step", "step.code", "step.who", "under_review", "waiting_on"] satisfies Field<RunData>[]),
    "measurement_review", "agent_gain.says", "why_note", // reportedRun
  ],
  "kit pull": ["after_check"],
  "kit check": ["after_check", "machine_gpus", "order.engine_version", "engine_install", "this_machine.engine", "model_folder", "model_matches", "second", "needs_rows", "made_python"],
  "kit verify": [
    ...(["body", "body.loads", "sha256", "program.verdict", "priced.missing", "reason", "verification_issue", "post_recovery"] satisfies Field<Verified>[]),
    "serve_withheld", "ask", "agreed", "kit_kind", "here.says", "requests.handed_on", "share", // kit/run.ts
  ],
  "kit serve": ["verify_needed", "verify_line", "model_status", "url"],
  deploy: [
    "kit_kind", "phase", "post", "posted", "post_unconfirmed", "poll_after_s", "verification_started_now", "why",
    "next_step", "input", "input.says", "input.form", "input.also", "input.line", "missing_loads", "server_verdict",
    "verdict", "lines", "port", "started", "address_note", "switch", "not_measured", "words", "way_back",
    "before_use", "use", "use_python", "use_needs", "use_step", "project_step", "uses_gpus", "uses_gpus.in_front",
  ],
  update: [...(["take", "new_kit.dir", "finish", "prior_check", "retry_check"] satisfies Field<Updated>[]), "next_step"],
};

// A field in a trace or in a check does not prove that kit verify returns it.
// The first entry covers the common rules. Each following entry is a guide step.
const sources = [
  ["guide", "version", "login", "whoami", "prepare"],
  ["help", "mcp"], ["check", "kit pull"], ["doctor", "detect", "gpu-test"],
  ["bench", "catalog", "check", "models", "run"], ["check", "optimize", "runs", "run", "trace import"],
  ["run", "logs", "check"], ["doctor", "run", "kit pull", "kit pack"],
  ["run", "kit pull", "kit check", "kit verify", "deploy", "update"],
  ["kit check", "kit verify"], ["run", "kit check", "kit verify", "kit status", "deploy"],
  ["run", "kit check", "kit verify", "kit serve", "kit rollback", "kit status", "deploy"],
];

const readings: Record<string, string[]> = {
  start: ["models", "check"], short: [], LOCAL_GUIDE: [],
  review: ["help", "mcp", "run", "logs"],
  resume: ["help", "mcp", "run", "logs", "deploy", "kit verify"],
  NEVER: ["deploy", "kit verify"],
  own: ["doctor", "check", "models", "connect", "run", "deploy"],
};
const pageSources = ["catalog", "models", "check", "brief", "optimize", "run", "deploy"];

test("named answer members follow the result schema down to the last field", () => {
  const common = new Set<string>();
  collectPaths(common, catalog.result_schema as unknown as Shape);
  for (const name of ["link", "code"] satisfies (keyof Human)[]) common.add("human." + name);
  for (const name of ["without_sign_in", "sent", "workspace", "order_id", "owner_only", "opens_utc", "needs", "free_gpus",
    "engine_install", "missing", "differs", "download_line", "download_help", "reason", "kit_folders"]) common.add("error.data." + name);
  for (const [part, text] of Object.entries(parts)) {
    const numbered = part === "GUIDE" || part === "MCP_GUIDE" || part.includes("path ");
    for (const section of text.split(/^(?=## \d+\. )/m)) {
      const step = Number(/^## (\d+)\./.exec(section)?.[1] ?? 0);
      const commands = numbered ? sources[step]! : readings[part] ?? pageSources;
      const known = new Set(common);
      for (const name of [...sources[0]!, ...commands]) {
        collectPaths(known, catalog.data_schemas[name]! as Shape, "data");
        for (const field of extra[name] ?? []) known.add("data." + field);
      }
      const names = section.match(/\b(?:data|error|human|next)(?:\[\d*\])?(?:\.[a-zA-Z_]\w*(?:\[\d*\])?)+/g) ?? [];
      const unknown = names.filter(path => !known.has(path.replace(/\[\d+\]/g, "[]")));
      expect([...new Set(unknown)], part + " step " + step).toEqual([]);
    }
  }
});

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
    const at = w.indexOf("=");
    const flag = at === -1 ? w : w.slice(0, at);
    const p = l.cmd.params.find((q) => !q.positional && `--${q.name}` === flag);
    if (!p) {
      bad.push(`${l.text}: ${w} is not a flag of rightnow ${l.cmd.words.join(" ")}`);
      continue;
    }
    if (p.type === "boolean") {
      if (at !== -1) bad.push(`${l.text}: ${flag} takes no value`);
      continue;
    }
    const v = at === -1 ? rest[i + 1] : w.slice(at + 1);
    if (v === undefined || (at === -1 && v.startsWith("--"))) continue;
    if (at === -1) i++;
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

  test("every named prompt resolves and each tool is served with the arguments its schema takes", () => {
    const texts = [INSTRUCTIONS, JSON.stringify(toolList())];
    for (const text of texts) {
      for (const m of text.matchAll(/\brightnow_[a-z_]+/g)) {
        const name = m[0].replace(/_+$/, "");
        if (name === "rightnow") continue;
        if (text.slice(m.index! + m[0].length).startsWith(" prompt")) {
          expect(guideRequest("prompts/get", { name }), name).toHaveProperty("result.messages");
        } else {
          expect(tools[name], name).toBeDefined();
        }
      }
    }
    for (const m of INSTRUCTIONS.matchAll(/\b(rightnow_[a-z_]+) \{([^}]*)\}/g)) {
      const tool = tools[m[1]!]!;
      for (const part of m[2]!.split(",").map((s) => s.trim())) {
        const [name, value] = part.split(":") as [string, string | undefined];
        const key = name.replace(/^"([a-z][a-z0-9_-]*)"$/, "$1");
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

  test("the guide and the instructions say what a trace is and that it stays here, in the same words", () => {
    const line = "A trace is optional. It is a local summary of the traffic. It stays on this machine, and no run reads it.";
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
      expect(text, name).toContain("a submission ends with error.code request_open_exists");
      expect(text, name).toContain("error.data.order_id from that submission. If the ID is missing, stop.");
      expect(text, name).not.toContain("the check ends with error.code request_open_exists");
      expect(text, name).toMatch(/Confirm (?:the exact|that) ID and (?:the )?workspace with the person before following it/);
      // A run optimize was not given: the reason is shown and the agent stops, with no page that sends the same ask elsewhere.
      const uncertain = text.indexOf("If error.data.start_unconfirmed is true, stop before acting on any error code, hint or retry.");
      expect(uncertain, name).toBeGreaterThan(-1);
      expect(text.indexOf("For not_yet on the initial request, show the reason in error.hint and stop."), name).toBeGreaterThan(uncertain);
      expect(text, name).not.toContain("If it ends with error.code not_yet, nothing was asked or charged");
    }
    expect(START_WAY).toContain("nothing was asked: show the person the reason and what to change");
    expect(START_WAY).toContain("proceed only for a type that starts, and stop when none does");
    expect(START_WAY).toContain("a submission ends with error.code request_open_exists");
    expect(START_WAY).toContain("error.data.order_id from that submission. If the ID is missing, stop.");
    // Both rules precede any request to prepare the run.
    const yes = INSTRUCTIONS.indexOf("Only for that explicit instruction to prepare the run, call rightnow_optimize");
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
    expect(GUIDE).toContain("Leave `--engine` and `--preference` out. RightNow picks the engine. Never ask about it.");
    // The goal is one plain question, and only where RightNow's own list has goals to choose from. No text of an agent names one for every model.
    for (const line of ["When given, data.goal_says of the check names what the run makes faster. Only where `rightnow catalog --json` has data.focus_offered, ask one question, unless they said it already: \"What has to be fast?\"", "Where it has none, never ask about a goal."]) expect(GUIDE).toContain(line);
    for (const [name, text] of Object.entries(TEXTS)) expect(text, name).not.toMatch(/the goal is speed (?:for each|per) user/i);
    expect(INSTRUCTIONS).toContain("today-engine and today-engine-version (as rightnow_detect read them) when you measured and have explicit permission to share the measurements. Omit engine. RightNow picks it.");
    for (const [name, text] of Object.entries(TEXTS)) {
      if (/yours-today/.test(text)) expect(text, name).toMatch(/today-engine/);
      expect(text, name).not.toMatch(/--yours-today[^.]*--engine ENGINE/);
    }
  });

  test("Check keeps cents for automation and shows the owner one run estimate in dollars", () => {
    for (const text of [GUIDE, START_WAY, skillBody(), INSTRUCTIONS]) {
      expect(text).toContain("data.at_most_cents is the most the run can cost, in US cents");
      expect(text).toContain("Show At most once, written as the CLI writes money: USD in front and two decimals");
      expect(text).toContain("Divide cents by 100");
      expect(text).not.toContain("At most (data.at_most_cents, in cents) as check returns");
      expect(text).toContain("If absent, say the price is unavailable");
      expect(text).toContain("The owner reviews the final limit before Start");
    }
    const amount = catalog.data_schemas.check!.properties.at_most_cents as { description: string };
    expect(amount).toMatchObject({ type: "integer", minimum: 0 });
    expect(amount.description).toContain("US cents");
    expect(catalog.data_schemas.check!.required ?? []).not.toContain("at_most_cents");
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

test("each guide starts a requested sign-in without a preliminary question or a second turn", () => {
  const guides = { ...TEXTS, MCP_GUIDE, NEVER,
    normal: pathStep(2)!, tools: pathStep(2, true)!, own: ownGuide(), skill: skillBody() };
  // Where prepare leads, it signs in by itself: they only hand on its link or code with the one sentence.
  const led = { PAGE, MCP_PAGE, WEB_GUIDE, SHORT_PROMPT, START_PROMPT };
  for (const [name, text] of Object.entries({ ...guides, ...led })) {
    expect(text, name).toContain("Press Authorize only if you asked me for this just now.");
    if (name in led) {
      expect(text, name).not.toContain("the page has opened");
      expect(text, name).toMatch(/with next[,:]? run (?:it|next) .*?in the same turn.*?without next.*?end your turn.*?data\.resume/is);
    }
    else {
      expect(text, name).toMatch(/say (?:only )?(?:its )?human\.say\b/);
      expect(text, name).not.toContain("A page opens now");
      expect(text, name).toMatch(/rightnow[ _]whoami/);
    }
    expect(text, name).not.toMatch(/(?:shall|may|can) I (?:start (?:the )?(?:RightNow )?sign-in|sign (?:you )?in)|tell me (?:once|when).*Authoriz|(?:once|when) they say (?:that )?they pressed Authorize|(?:login|sign-in)[^.\n]*show_first|While data\.state is pending[^.\n]*(?:end your turn|show_first)/i);
  }
});

describe("agent entry points keep browser review on the existing sign-in", () => {
  test("the agent checks the workspace before asking the owner for a new sign-in", () => {
    let ordering = 0;
    // The pasted prompt begins with prepare, which asks for a sign-in by itself. The guide behind it is held here.
    for (const [name, text] of Object.entries({ ...TEXTS, prompt: START_WAY.slice(START_PROMPT.length) })) {
      if (!/rightnow optimize|rightnow_optimize/.test(text)) continue;
      ordering++;
      const first = text.match(/rightnow login[^\n]*|rightnow_login[^\n]*/)?.[0] ?? "";
      const identity = text.search(/rightnow(?: |_)whoami/);
      expect(identity, name).toBeGreaterThanOrEqual(0);
      expect(identity, name).toBeLessThan(text.indexOf(first));
      expect(text, name).toContain("data.can_request");
      expect(first, name).toMatch(/^(rightnow login --json|rightnow_login and include workspace)/);
      expect(text, name).toContain("even when data.can_request is false");
      expect(text, name).toContain("A person orders on the Start page.");
      expect(text, name).not.toMatch(/direct submission|request:true/i);
    }
    // The guide, the prompt a person pastes and the MCP instructions all lead to an order.
    expect(ordering).toBe(3);
  });
});

describe("the serve line is offered only where the CLI's own verify says it counts", () => {
  test("guide step 11 and the MCP instructions offer it only when the latest verify lists rightnow_kit_serve in next", () => {
    const step11 = GUIDE.slice(GUIDE.indexOf("## 11."), GUIDE.indexOf("## The report"));
    expect(step11).toContain("Offer the serve line only when the latest `rightnow kit verify KIT --model MODEL_DIR --last --json` result, read after any approved send, lists rightnow_kit_serve in next.");
    expect(step11).toContain("Otherwise stop. Show data.verdict and data.reason when present.");
    expect(step11).toContain("For older kits also show any data.priced.missing, data.program.verdict and data.serve_withheld.");
    expect(step11).toContain("Skip managed deploy.");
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
    prompt: START_WAY,
    skill: skillBody(),
    instructions: INSTRUCTIONS,
    agent_continue_prompt: TEXTS.agent_continue_prompt!,
  };

  test("a background wait names no time limit of its own, and a foreground one is --timeout 240 twice: 10 minutes in all with what stands around them", () => {
    // Some agents end a command after five minutes, so one wait is shorter than that.
    expect(2 * 240).toBeLessThanOrEqual(MCP_RUN_WAIT_MAX_S);
    for (const [name, text] of Object.entries(waits)) {
      expect(text, name).toContain("10 minutes in all");
      expect(text, name).not.toMatch(/86400|86 400|24 hours/);
      for (const m of text.matchAll(/--wait --until done((?: --[a-z-]+(?: [0-9]+)?)*)/g)) {
        const timeout = /--timeout ([0-9]+)/.exec(m[1]!)?.[1];
        if (timeout !== undefined) expect(timeout, `${name}: ${m[0]}`).toBe("240");
      }
    }
    // Over MCP the same bound, with no call left to run without end.
    expect(INSTRUCTIONS).toMatch(/until:"done"\} again while data\.settled is false, for at most 10 minutes in all/);
    expect(GUIDE).toMatch(/Over MCP[^\n]*for at most 10 minutes in all/);
  });

  test("every 'wait again' keeps the foreground bound: the guide's step 6, the pasted prompt's exit codes and each MCP wait", () => {
    const step6 = GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7."));
    const again = [...step6.matchAll(/(?:Then run|Run) the same (?:wait|command) again([^.]*)\./g)];
    // Only a delayed or unchanged read repeats automatically. A cancelled wait stays cancelled.
    expect(again.length).toBeGreaterThanOrEqual(2);
    expect(step6).toContain("For kit_clearing, wait on the same run. Keep foreground waits within the 10 minutes below");
    expect(step6).toContain("Resume the same wait only when the person wants to continue");
    for (const m of again) expect(m[0]).toContain("(in the foreground, only within the 10 minutes in all");
    // Over MCP each run wait that calls again names the same bound, the first one too.
    const calls = INSTRUCTIONS.split(/\.\s+(?=[A-Z])/).filter((s) => s.includes("rightnow_run") && s.includes("again while data."));
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const s of calls) expect(s).toContain("for at most 10 minutes in all");
    const wait = (toolList() as { name: string; inputSchema: { properties: Record<string, { description?: string }> } }[]).find((t) => t.name === "rightnow_run")!.inputSchema.properties.wait!.description!;
    expect(wait).toContain("call it again, for at most 10 minutes in all");
  });

  test("a customer step never grants the agent authority to buy or use the kit", () => {
    const step6 = GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7."));
    for (const [name, text] of Object.entries({ ...TEXTS, step6 })) {
      expect(text, name).toContain("customer means the buyer's side");
      expect(text, name).toContain("A run's price includes its kit, so nothing is bought after the result.");
      expect(text, name).toContain("which the person alone can do on the run page");
      expect(text, name).toContain("pull_kit, verify_kit and check_below grant no permission");
    }
  });

  test("a resumed run names the confirmed ID and promises only a bounded check", () => {
    for (const [name, text] of Object.entries({ guide: GUIDE, prompt: START_WAY, instructions: INSTRUCTIONS })) {
      expect(text, name).toContain("Run RUN_ID is still going");
      expect(text, name).toContain("Replace RUN_ID with the confirmed ID");
      expect(text, name).toContain("within the remaining wait time");
    }
  });

  test("the guide promises no line on the run page that a running run does not show", () => {
    expect(GUIDE).not.toContain("pasting the line from the run page");
    expect(GUIDE).toContain("In a later session outside review, confirm the same workspace");
    expect(GUIDE).toContain("Keep the original checks and stop after that read.");
    expect(GUIDE).toContain("Use the last delivered cursor only for logs");
  });

  test("while deploy verifies, every deploy loop waits data.poll_after_s between runs, the number deploy answers", () => {
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    expect(step8).toContain("data.poll_after_s");
    expect(INSTRUCTIONS).toContain("While data.state is verifying, wait data.poll_after_s seconds");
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
    for (const word of ["server_differs", "data.server_verdict", "priced_load_missing", "data.missing_loads", "gpu_differs", "report_mismatch", "selection_changed"]) {
      for (const [name, text] of Object.entries(loops)) expect(text, name).toContain(word);
    }
  });

  test("the guide says the numbers were sent only when data.posted says so, and its report reads both", () => {
    expect(GUIDE).not.toContain("so the run page reads verified on their GPUs");
    const step8 = GUIDE.slice(GUIDE.indexOf("## 8."), GUIDE.indexOf("## 9."));
    expect(step8).toContain("data.posted");
    expect(TEXTS.agent_continue_prompt).toContain("only if data.posted is true");
    expect(INSTRUCTIONS).toContain("Only data.posted:true confirms receipt");
    expect(INSTRUCTIONS).toContain("At ready, keep data.lines private.");
    expect(INSTRUCTIONS).not.toContain("show data.lines when data.state is ready");
    expect(INSTRUCTIONS).toContain("separate decisions to stop the kit and start stock");
    const report = GUIDE.slice(GUIDE.indexOf("## The report"));
    expect(report).toContain("data.state with data.why");
    expect(report).toContain("data.posted");
  });
});

describe("the GPU machine signs in with what it needs, and a new sign-in code is always shown", () => {
  test("an installed copy on a second machine must support the task before any workspace read", () => {
    const step7 = GUIDE.slice(GUIDE.indexOf("## 7."), GUIDE.indexOf("## 8."));
    const transfer = step7.slice(step7.indexOf("Otherwise ask the person"));
    let previous = -1;
    for (const part of [
      "permission for the reads there", "even if already connected", "Reuse the installed CLI",
      "Only if missing", "`rightnow version --json`", "data.version", "required commands and options",
      "If support is missing or unclear, stop", "Never drop a required option or upgrade on your own",
      "`rightnow whoami --json`",
    ]) {
      const current = transfer.indexOf(part);
      expect(current, part).toBeGreaterThan(previous);
      previous = current;
    }
    expect(transfer).toContain("Stop on a mismatch or missing workspace details");
    expect(transfer).toContain("verify the original data.workspace.id and data.workspace.slug");
    expect(transfer).toContain("Only the owner authorizes it");
    expect(START_WAY).toContain("Read step 7 here before changing machines.");
    expect(transfer).toContain("rightnow version --json");
  });

  test("guide step 7 signs the GPU machine in with plain login, never --request", () => {
    const step7 = GUIDE.slice(GUIDE.indexOf("## 7."), GUIDE.indexOf("## 8."));
    expect(step7).toContain("stop unless error.code is signed_out and human.action is sign_in");
    expect(step7).toContain("verify the original data.workspace.id");
    expect(step7).toContain("`rightnow login --json`");
    expect(step7).not.toMatch(/login --request|as in step 2 \(over SSH/);
  });

  test("the show-once rule keys on the sign-in code too, in the guide and the MCP instructions", () => {
    for (const [name, text] of Object.entries({ guide: GUIDE, instructions: INSTRUCTIONS })) {
      expect(text, name).toContain("the same data.step.code, human.link and human.code you already showed");
      expect(text, name).toContain("a new sign-in code is always shown");
    }
  });

  test("a manual browser link is usable and the device code stays separate on every surface", () => {
    const tools = toolList() as { name: string; inputSchema: { properties: { wait: { description: string } } } }[];
    const login = tools.find(t => t.name === "rightnow_login")!;
    const wait = login.inputSchema.properties.wait.description;
    expect(wait).toContain("Show human.say and human.link even if no page opened.");
    expect(wait).toContain("Use only the page and code this reply returned together.");
    for (const [name, text] of Object.entries(TEXTS)) {
      expect(text, name).toContain("Prefer browser sign-in when available.");
      expect(text, name).toContain("show human.say and human.link");
      expect(text, name).toContain("Use only the page and code this CLI returned together for this pending sign-in.");
    }
    for (const [name, text] of Object.entries({ ...TEXTS, login: wait })) {
      expect(text, name).toContain("even if no page opened");
      expect(text, name).toContain("Ignore codes from any other source.");
      expect(text, name).toContain("Never put the code in a link.");
      expect(text, name).toContain("Never enter a code or approve sign-in for the person.");
      expect(text, name).not.toMatch(/browser it opens|has opened RightNow's page|answers data.method device:/);
    }
  });

  test("each published prompt goes on after a sign-in with the result's own step, never a line it rebuilds", () => {
    for (const name of ["guide", "prompt", "agent_prompt", "agent_review_prompt", "agent_continue_prompt"]) {
      const text = TEXTS[name]!;
      expect(text.match(/While data\.state is pending: with next, run it unchanged in the same turn\. Without next, write the person its link or code \(data\.next_step\) and end your turn\. Once they say that they pressed, run data\.resume\./g), name).toHaveLength(1);
      expect(text, name).toContain("Stop on error.");
      expect(text, name).toContain("Continue only after data.state reads signed_in");
      expect(text, name).not.toContain("until data.state reads signed_in");
      expect(text, name).not.toMatch(/login --wait/);
    }
  });
});

describe("the selected CLI is used after installation", () => {
  test("the guide, prompts and a skill with a known path name the full path for every command", () => {
    const texts = {
      guide: GUIDE,
      prompt: START_WAY,
      agent_prompt: TEXTS.agent_prompt!,
      agent_review_prompt: TEXTS.agent_review_prompt!,
      agent_continue_prompt: TEXTS.agent_continue_prompt!,
      skill_by_path: skillBody(VERSION, "/opt/rn/bin/rightnow"),
    };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).toMatch(/(?:full path for every RightNow command|by its full path, `[^`]+`, for every command)/);
      expect(text, name).not.toMatch(/(?:is|still) not found, call it/);
    }
  });

  test("installed skill distinguishes PowerShell from Bash for a Windows path", () => {
    const bin = "C:\\Tools and apps\\O'Brien\\rightnow.exe";
    const line = skillBody(VERSION, bin).split("\n").find(l => l.includes("by its full path"))!;
    expect(line).toContain("`'C:/Tools and apps/O'\\''Brien/rightnow.exe'` in Bash");
    expect(line).toContain("`& 'C:\\Tools and apps\\O''Brien\\rightnow.exe'` in PowerShell");
    expect(skillBody(VERSION, "C:\\Tools\\rightnow.exe")).toContain("`C:/Tools/rightnow.exe`");
  });

  test("the skill setup writes names the full path of the CLI that wrote it, since the agent that reads it never saw the installer", () => {
    expect(skillBody(VERSION, "/opt/rn/bin/rightnow")).toContain("Call rightnow by its full path, `/opt/rn/bin/rightnow`, for every command, even when rightnow is found on PATH: an older rightnow may come first there.");
    // A path a shell would split is quoted as the CLI's own next lines quote it.
    expect(skillBody(VERSION, "/opt/my tools/rightnow")).toContain("by its full path, `'/opt/my tools/rightnow'`, for every command");
  });

  test("a portable skill takes the copy that runs as plain rightnow when the path is unknown", () => {
    const portable = skillBody(VERSION, "rightnow");
    expect(portable).toContain(CLI_PATH);
    expect(portable).not.toContain("its installer printed");
    expect(GUIDE).toContain(CLI_PATH);
    expect(START_WAY).toContain(CLI_PATH);
    for (const prompt of [START_PROMPT, SHORT_PROMPT]) {
      expect(prompt).toMatch(/run the line in next, unchanged/i);
      expect(prompt).not.toMatch(/\$\(command -v|\b(?:nohup|setsid)\b|rightnow optimize ORG\/NAME --gpu here/);
    }
    for (const guide of [GUIDE, PAGE, WEB_GUIDE, portable, skillBody(VERSION, "/opt/rn/bin/rightnow"), pathStep(1)!, ownGuide()]) {
      expect(guide).toContain("full path");
      expect(guide).toContain("one line per call");
      expect(guide).toContain("exactly as the answer gives it");
      // The two install lines are the one pipe, and they stand as the installer's own page has them.
      expect(guide.replaceAll("curl -fsSL https://www.rightnowai.co/cli/install.sh | sh", "").replaceAll("irm https://www.rightnowai.co/cli/install.ps1 | iex", "")).not.toMatch(/\$\(command -v|\b(?:nohup|setsid)\b|\s\|\s|rightnow optimize ORG\/NAME --gpu here/);
    }
    expect(CLI_PATH).toContain("data.executable and data.plain_rightnow in version --json");
    expect(GUIDE).toContain("Keep every argument after it unchanged.");
    expect(GUIDE).toContain("Never evaluate a printed line as shell code.");
  });
});

describe("what the wait for the end's exit code means, in every text that names it", () => {
  // Each text an agent reads the exit code of `rightnow run RUN --wait --until done` by: the guide's step 6 (the pasted
  // prompt sends the agent there) and the skill's step 2.
  const rules: Record<string, string> = {
    guide: GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7.")),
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
    // Access errors and a missing run have their own exits, separate from outcomes.
    const outcomes = new Set(Object.values(OUTCOME_EXIT).map(exitOf));
    const auth = exitOf(ERRORS.signed_out.exit);
    const missing = exitOf(ERRORS.not_found.exit);
    for (const code of [auth, missing]) expect(outcomes.has(code)).toBe(false);
    for (const code of ["keychain_unread", "other_workspace", "workspace_unverified", "insufficient_scope", "token_expired"] as const) {
      expect(exitOf(ERRORS[code].exit), code).toBe(auth);
    }
    for (const name of ["guide"]) {
      const text = rules[name]!;
      const first = text.indexOf(ERROR_FIRST);
      expect(first, name).toBeGreaterThan(-1);
      // The error is read before any outcome: the rule and the two named exits come before the list's first exit.
      const list = markOf(text, EXIT.ok);
      expect(list, name).not.toBeNull();
      const guidance = text.slice(first, list!.index);
      expect(guidance, name).toContain(`Exit ${auth} covers access errors.`);
      expect(guidance, name).toContain("Only signed_out with human.action sign_in allows one login");
      expect(guidance, name).toContain("rightnow login --workspace SLUG --json");
      expect(guidance, name).toContain("While pending: with next, run it unchanged in the same turn. Without next, write them the link or code and end your turn. Once they say that they pressed, run data.resume.");
      expect(guidance, name).toContain("rightnow whoami --json confirms the original data.workspace.id");
      expect(guidance, name).toMatch(/keychain_unread[^.]*unlocked/);
      expect(guidance, name).toMatch(/other_workspace or workspace_unverified[^.]*leave the sign-in alone/);
      expect(guidance, name).toMatch(/insufficient_scope on a read[^.]*stop and check the original workspace without requesting more access/);
      expect(guidance, name).toMatch(/token_expired[^.]*renew access/);
      expect(guidance, name).toContain("data.workspace.id and data.workspace.slug");
      expect(guidance, name).toContain("Never switch profiles, request tokens or end a session");
      expect(guidance, name).toContain("original run ID and last completed log cursor");
      expect(guidance, name).toContain(`Exit ${missing} means the run was not found here.`);
      expect(guidance, name).toContain("Never repeat an order");
      expect(TEXTS[name], name).toContain("check error.code before any after_they_pressed or next");
      // The release's figure scan reads no exit code here as a price or a gain.
      expect(scanFigures(text), name).toEqual([]);
    }
    // The skill's line says it in the same words once it names the rule.
    if (rules.skill!.includes("When ok is false")) expect(rules.skill).toContain(ERROR_FIRST);
  });

  test("exit 9 can be a result with no kit or an unknown ending", () => {
    const result = waited({ state: "confirmed", kit_not_taken: true });
    const unknown = { ...waited({}), still: true };
    expect(outcomeOf(result)).toBe("ended");
    expect(outcomeOf(unknown)).toBe("still");
    expect(exitOf(OUTCOME_EXIT.ended)).toBe(exitOf(OUTCOME_EXIT.still));
    for (const [name, text] of Object.entries(rules)) {
      expect(text, name).toContain("kit_not_taken");
      expect(text, name).toContain("still");
      expect(text, name).toContain("run page");
    }
    expect(rules.guide).toContain("stop when data.settled is true even if data.changed is false");
  });

  test("exit 6 is the run's own payment or Start, or a kit payment that clears: a step is shown only with a human block", () => {
    // The same exit ends a wait on the person's step for the run and on a kit payment that is clearing, which is nobody's.
    const six = exitOf(OUTCOME_EXIT.payment);
    expect(outcomeOf(waited({ state: "waiting", waiting_on: "payment", step: { code: "pay_run", who: "owner", until_utc: null } } as Partial<Waited["data"]>))).toBe("payment");
    expect(outcomeOf(waited({ state: "confirmed", kit_state: "payment_pending", step: { code: "kit_clearing", who: "timer", until_utc: null } } as Partial<Waited["data"]>))).toBe("payment");
    for (const name of ["guide"]) {
      const words = said(rules[name]!, six);
      expect(words, name).toContain("human block");
      expect(words, name).toContain("current human block once if present");
      expect(words, name).toContain("For kit_clearing");
      expect(words, name).toContain("Start");
      expect(words, name).not.toMatch(/^a step of (?:mine|the person's) waits/);
    }
    // In the pasted prompt, 6 is never only the kit's: the run's own payment or Start ends the wait with it too.
    expect(said(rules.guide!, six)).toContain("Only the owner presses Start or pays");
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

  test("a kit refusal cannot authorize a new purchase, a blind retry or a download", () => {
    // While a kit's payment clears, the pull's refusal has no human block: nothing is the person's to do.
    const clearing = toError(402, { error: { code: "payment_not_cleared", data: { kit_lock: "clearing", opens_utc: "2030-01-01T00:00:00Z" } } }, "/optimizations/run_clear001/kit");
    expect([clearing.code, clearing.human]).toEqual(["payment_not_cleared", undefined]);
    expect(clearing.next?.length).toBe(1);
    expect(ERRORS.payment_not_cleared.next).toContain("Never pay again");
    expect(ERRORS.payment_not_cleared.next).not.toContain("run next[0]");
    const rule = TEXTS.agent_prompt!.slice(TEXTS.agent_prompt!.indexOf("If error.data.owner_only"));
    for (const text of [rule, GUIDE, ERRORS.kit_not_bought.next, ERRORS.payment_not_cleared.next]) {
      expect(text).toContain("owner_only");
      expect(text).toContain("ask whoever pays for this workspace and stop");
    }
    expect(rule).toContain("only the checked run page if supplied");
    expect(rule).toContain("For payment_not_cleared, check the run again");
    expect(rule).not.toContain("run next[0]");
  });
});

describe("what serves on the person's GPUs is theirs: a free_gpus block and a switch (U23)", () => {
  test("the deploy line runs again only once the person says what serves there is stopped, never in a loop", () => {
    const texts: Record<string, string> = { guide: GUIDE, instructions: INSTRUCTIONS, json_flag: catalog.json_flag, agent_prompt: TEXTS.agent_prompt!, prompt: START_WAY };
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
    // They come with every answer of the guide (data.never), and the prompt stops where they are missing.
    expect(NEVER).toContain("ask me in its own message whether to start the kit on its port");
    expect(START_PROMPT).toContain("data.never");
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
    expect(step3).toContain("If detect finds no engine here, ask for the GPU type and count they use, unless already known.");
    expect(step3).toContain("Never propose a type yourself.");
    // A person at home is asked about like anybody else: never sent away, and never promised anything.
    expect(step3).toContain("One they rent counts as theirs.");
    expect(step3).toContain("Add `--personal` only for personal use.");
    expect(step3).toContain("Tell them that answer: a run starts there only where the check says so, nobody promises a gain, and you name no date.");
    expect(step3).not.toContain("ask RightNow for nothing");
    expect(START_WAY).toContain("Ask which computer has the GPU.");
    expect(START_WAY).toContain("Never rent one for them.");
  });

  test("the GPU machine is this one when doctor's os and gpu checks pass here, else ask for the Linux machine with the kit's GPUs", () => {
    const step7 = GUIDE.slice(GUIDE.indexOf("## 7."), GUIDE.indexOf("## 8."));
    expect(step7).toContain("On the original machine, continue to step 8 only if");
    expect(step7).toContain("reports a pass for both os and gpu in data.checks");
    expect(step7).toContain("Otherwise ask the person for the Linux machine with the kit's GPUs");
    // The pasted prompt wins over the guide: it keeps the guide's GPU type condition too.
    expect(step7).toContain("and its GPUs are the kit's type.");
    expect(step7).toContain("Confirm the GPU type before step 8.");
    expect(step7).toContain("A warning never means the GPUs are idle.");
  });

  test("the run is asked only on the GPU types that start, in the pasted prompt, the guide and the MCP instructions", () => {
    for (const text of [GUIDE.slice(GUIDE.indexOf("## 5."), GUIDE.indexOf("## 6."))]) {
      expect(text).toContain("the check's exact rightnow optimize step once, from next now or from data.if_yes after the person's yes");
      expect(text).toContain("If the selection changes, ask before checking again");
    }
    expect(INSTRUCTIONS).toContain("call rightnow_optimize with next.arguments or, after their yes, data.if_yes.arguments");
    expect(INSTRUCTIONS).toContain("When GPU choices change, stop and check the revised selection only with permission");
  });
});

describe("a run's result in an agent's words: identical only on RightNow's yes, a pair of rates only on the gain's basis", () => {
  test("the starter, guide and review name the confirmed load alongside identical outputs", () => {
    const step6 = GUIDE.slice(GUIDE.indexOf("## 6."), GUIDE.indexOf("## 7."));
    const review = TEXTS.agent_review_prompt!;
    for (const [name, text] of [["guide", step6], ["agent_review_prompt", review]] as const) {
      const claim = text.slice(text.indexOf("Say identical outputs on the tested requests"));
      expect(claim, name).toStartWith("Say identical outputs on the tested requests");
      expect(claim, name).toContain("data.result.identical_on_tested is true");
      expect(claim, name).toContain("data.result.grade is exact");
      expect(claim, name).toContain("data.result.best.outputs is identical");
      expect(claim, name).toContain("Give data.result.best.at_load in the same sentence");
      expect(claim, name).toContain("one request at a time for 1");
      expect(claim, name).toContain("number of requests at once");
      expect(claim, name).toContain("If the load is missing or data.result.best.confirmed is not true, never claim identical outputs.");
      expect(text, name).toContain("data.result.best when it is there");
      expect(text, name).toMatch(/[Ww]ithout it, show no pair of rates/);
    }
    for (const [name, text] of [["guide", step6]] as const) {
      expect(text, name).toContain("a tiny difference on the tested requests when data.result.grade is tiny");
      expect(text, name).toContain("data.result.best.outputs is near_identical, otherwise say load unconfirmed");
    }
    expect(step6).toContain("Identical means each tested answer had the same tokens as stock and ended at the same point.");
    // One rule for a held result, in one closed member every run read hands on (data.under_review).
    expect(step6).toContain("When data.under_review is true, the result is under review: say no gain, kit or outputs of it.");
    expect(NEVER).toContain("Call nothing a gain without a confirmed measurement.");
    expect(review).toContain("When data.under_review is true, the result is under review: name no gain, kit or outputs of it.");
    for (const [name, text] of [["guide", step6], ["agent_review_prompt", review]] as const) {
      expect(text, name).not.toMatch(/data\.step\.code (reads|is not) held|data\.waiting_on reads review/);
    }
    for (const [name, text] of Object.entries(TEXTS)) {
      expect(text, name).not.toMatch(/bit-identical|bit for bit|answers identical to stock|data\.result\.headline \(stock beside/i);
    }
  });
});
