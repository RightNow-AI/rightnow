// docs/commands.json as scripts/catalog.ts builds it: the error codes an agent can branch on, the --json shape, and the
// one prompt for a coding agent. The catalog is built in memory here: importing the script writes no file.
import { describe, expect, test } from "bun:test";
import { agentPromptTemplate, renderAgentPrompt } from "../scripts/agent-prompt.ts";
import { buildCatalog, catalogMarkdown } from "../scripts/catalog.ts";
import { scanAgentWords, scanText } from "../scripts/words.mjs";
import { ERRORS } from "../src/core/codes.ts";
import { CliError, EXIT } from "../src/core/errors.ts";
import { errorBody, MCP_CALL_WAIT_S } from "../src/core/output.ts";
import { runFolder } from "../src/remote.ts";
import { npmChannel } from "../src/core/packages.ts";
import { VERSION } from "../src/core/version.ts";
import { GUIDE, guideText, MCP_PAGE, NEVER, PAGE } from "../src/agent/text.ts";
import { callWords, handle, MCP_RUN_WAIT_MAX_S, toolList, WAY_LIST } from "../src/mcp.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import rawGuide from "../src/agent/guide.md" with { type: "text" };
import { START_WAY } from "./start-way.ts";

const catalog = buildCatalog();
const globalFlag = (word: string) => word === "--json" || word === "--help";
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

  test("network errors distinguish safe retries from a busy stop or an unconfirmed write", () => {
    const safe = new Set(catalog.errors.filter((e) => e.retry_safe).map((e) => e.code));
    // The person controls Stop. A lost write may be complete.
    const review = new Set(["stop_busy", "answer_lost", "kit_not_newest"]);
    for (const e of catalog.errors) if (e.exit === EXIT.network) expect(safe.has(e.code), e.code).toBe(!review.has(e.code));
    expect((errorBody("stop", new CliError("answer_lost", "The stop may have reached RightNow, but its answer did not come back whole.", "network")).error as { retry_safe: boolean }).retry_safe).toBe(false);
    for (const code of ["kit_busy", "call_running", "internal", "kit_not_ready", "kit_archive_invalid"]) expect(safe.has(code)).toBe(true);
    for (const code of ["signed_out", "usage", "insufficient_scope", "guide_differs", "kit_not_paid", "access_denied"]) expect(safe.has(code)).toBe(false);
    const failure = errorBody("kit pull", new CliError("kit_url_expired", "The kit's download link expired.", "network"));
    expect((failure.error as { retry_safe: boolean }).retry_safe).toBe(true);
    expect((errorBody("whoami", new CliError("signed_out", "Not signed in.", "auth")).error as { retry_safe: boolean }).retry_safe).toBe(false);
  });

  test("a changed kit selection always needs another review, even without a per-call retry override", () => {
    const code = "kit_not_newest";
    const refusal = errorBody("update", new CliError(code, ERRORS[code].meaning, ERRORS[code].exit));
    expect(refusal).toMatchObject({ ok: false, exit: 7, error: { code, exit: 7, retry_safe: false } });
    expect(catalog.errors.find(e => e.code === code)).toMatchObject({ exit: 7, retry_safe: false });
  });

  test("a network stop whose step is the person's (a proxy's refusal, a certificate not checked) is never retry safe; a time-out still is", () => {
    const safe = (cause: string) => (errorBody("whoami", new CliError("network", "Not reached.", "network", "Stop and tell the person.", { data: { cause } })).error as { retry_safe: boolean }).retry_safe;
    expect(safe("proxy")).toBe(false);
    expect(safe("tls")).toBe(false);
    expect(safe("timeout")).toBe(true);
    expect(safe("reset")).toBe(true);
  });

  test("each code's class and words say what happened: an engine that does not answer is the machine's, and a kit's payment names the line that met it", () => {
    // detect reads only this machine's engine: nothing refused anything, so it ends as metrics_unreachable does.
    expect(catalog.errors.find((e) => e.code === "detect_failed")?.exit).toBe(EXIT.machine);
    expect(ERRORS.detect_failed.next).toContain("--api-key-env");
    // A kit's payment is met by kit pull or by deploy (which pulls first): the step after it names both, never only the pull.
    for (const code of ["kit_not_bought", "payment_not_cleared"] as const) {
      expect(ERRORS[code].next, code).toContain("the same kit pull or deploy line again");
      expect(ERRORS[code].say, code).toContain("the same kit pull or deploy line again");
    }
    // one_job_closed and not_yet are RightNow's answer: the agent shows it and stops, never a narrower ask in its place
    // and never a page that sends the same ask somewhere else (tests/optimize.test.ts).
    expect(ERRORS.not_yet.next).toContain("The same ask gets the same answer");
    for (const code of ["one_job_closed", "not_yet"] as const) {
      for (const field of ["meaning", "next", "say"] as const) {
        expect(ERRORS[code][field], `${code} ${field}`).not.toMatch(/\byet\b|\btoday\b|rightnowai\.co|continue this run|error\.hint says the line drops|Run the line in error\.hint/);
      }
    }
  });

  test("one_job_closed describes this request and gives the agent no retry or substitute", () => {
    const listed = catalog.errors.find(e => e.code === "one_job_closed");
    expect(listed).toMatchObject({
      exit: 3, retry_safe: false,
      meaning: "RightNow refused this request.",
      next: "Show the person this refusal and stop. Do not retry or change the request.",
    });
  });

  test("needs_free_gpu is listed with the machine's exit: what serves is the person's to stop, never the agent's", () => {
    const listed = catalog.errors.find((e) => e.code === "needs_free_gpu");
    expect(listed?.exit).toBe(EXIT.machine);
    expect(listed?.retry_safe).toBe(false);
    expect(ERRORS.needs_free_gpu.next).toContain("Never stop it yourself");
    expect(ERRORS.needs_free_gpu.next).not.toContain("unless");
    expect(ERRORS.needs_free_gpu.next).toContain("the line in next");
    expect(ERRORS.needs_free_gpu.say).toBe("Nothing was started. If people use what serves on this machine's GPUs, leave it on. Choose another time or another computer with the same GPUs. Otherwise stop it yourself, then run the same deploy line again.");
  });

  test("ending a run: a stop is the run page's, and a withdraw keeps the person's y in their own terminal", () => {
    for (const field of ["meaning", "next", "say"] as const) {
      const said = ERRORS.end_needs_person[field];
      expect(said, field).not.toMatch(/stop\w* [^.]*answering y|end the run yourself, on its page or by answering y/i);
    }
    expect(ERRORS.end_needs_person.meaning).toContain("A run is stopped on its run page only.");
    expect(ERRORS.end_needs_person.meaning).toContain("A run is withdrawn on its run page, or by answering y in the person's own terminal.");
    // One sentence for a refused stop and a refused withdraw alike: it opens with neither act.
    expect(ERRORS.end_needs_person.say).toBe("No change was requested. End the run yourself on its page, if you want it ended. Before it is paid, you can also withdraw it by answering y in your own terminal.");
    expect(ERRORS.end_needs_person.say).not.toMatch(/^Nothing was sent\. (Stop|Withdraw)/);
    // A stop RightNow was busy for, or one it takes no stop for from here: the run page, never a y in a terminal.
    for (const code of ["stop_busy", "stop_not_open"] as const) {
      for (const field of ["meaning", "next", "say"] as const) expect(ERRORS[code][field], `${code} ${field}`).not.toMatch(/answer y|\byet\b/);
    }
    // No code speaks of what RightNow takes "today".
    for (const code of ["not_in_catalog", "not_open_yet"] as const) {
      for (const field of ["meaning", "next", "say"] as const) expect(ERRORS[code][field], `${code} ${field}`).not.toMatch(/\btoday\b|not open yet/i);
    }
  });

  test("the --json sentence names next, error.data and the stderr events the commands emit", () => {
    expect(catalog.json_flag).toContain("progress event with text in say");
    expect(catalog.json_flag).toContain("--quiet, -q and RIGHTNOW_QUIET=1");
    for (const word of ["next", "argv", "error.data", "error.retry_safe", "retry_after_s", "stderr", "started", "running", "download", "recording", "reconnecting", "reconnected"]) {
      expect(catalog.json_flag).toContain(word);
    }
    // Every event a command writes on stderr under --json, with the command that writes it.
    // run --wait writes run_waits_on_person once at its start when the run already waits on the person (tests/run-wait.test.ts).
    for (const named of ["watching (trace metrics)", "still_asking (bench, check and logs", "bench_load (bench)", "sign_in_waits (login and prepare)", "run_move (run --watch)", "run_waits_on_person (run --watch, and run --wait once at its start when the run already waits on the person)", "run_stage (run --wait --until done", "run_restarted (logs --follow, run --watch and run --wait)", "run_in_line_again (run --watch and run --wait", "waiting and still_waiting (run --wait, run --watch and optimize --wait in a shell", "run_log (logs --follow)"]) {
      expect(catalog.json_flag).toContain(named);
    }
    // Every ok result that does not exit 0 is named, deploy's not_verified and run --watch's end with the run waits.
    expect(catalog.json_flag).toContain("rightnow deploy exits 3 when data.state is not_verified");
    expect(catalog.json_flag).toContain("rightnow brief exits 3 when data.state is incomplete, and rightnow bench exits 3 when no load gave a speed");
    expect(catalog.json_flag).toContain("rightnow deploy --stop exits 7 when data.state is stopping");
    expect(catalog.json_flag).toContain("3 when data.record_changed is true");
    expect(catalog.json_flag).toContain("rightnow kit verify, also with --last, exits 3 when the result does not count as verified on this machine");
    expect(catalog.json_flag).toContain("rightnow run --watch exits 0 when its kit is ready or verified, 3 when it ends with no gain, 1 when it fails and 9 for ended or still.");
    // A run that ended before a result has its own exit code, never failed's.
    expect(catalog.json_flag).toContain("9 for ended (including a result without a kit when data.kit_not_taken is true)");
    expect(catalog.json_flag).not.toContain("quote ended");
    // A stop asks no question anywhere: only a withdraw's no in the person's own terminal ends ok with exit 3.
    expect(catalog.json_flag).toContain("rightnow withdraw exits 3 when the person answers no to the question in their own terminal, with data.withdrawn false");
    expect(catalog.json_flag).toContain("rightnow stop never stops a run: it asks nothing, sends nothing and ends with end_needs_person and the run page, where only the person stops it.");
    expect(catalog.json_flag).not.toContain("data.stopped or data.withdrawn false");
    // A free_gpus block names the deploy line that met it: the agent runs it again only on the person's word.
    expect(catalog.json_flag).toContain("A free_gpus block's wait_command is the same deploy line that met it: run it again only once the person says what serves on those GPUs is stopped, never in a loop.");
    // A wait RightNow says nothing moves on any more ends as still, with the same exit, in words true of any run read.
    expect(catalog.json_flag).toContain("or still (RightNow says nothing moves on it any more and the run read does not say how it ended), 6 for payment");
    expect(catalog.json_flag).not.toContain("in a state this rightnow cannot read");
    expect(catalog.json_flag).toContain("Keep every explicit --timeout, including MCP waits shorter than " + MCP_CALL_WAIT_S + " s");
    expect(catalog.json_flag).toContain("run --status-only exits 3 with ok true and data.review_required true");
    expect(catalog.json_flag).toContain("Exit 3 alone never establishes no_gain");
    expect(catalog.exit_codes).toContainEqual({ code: 9, name: "ended" });
    expect(catalog.json_flag).not.toContain("three exceptions");
  });
});

describe("the agent prompt", () => {
  test("every command it names in backticks is one the CLI has, with only that command's flags", () => {
    const lines = [...catalog.agent_prompt.matchAll(/`rightnow ([^`]+)`/g)].map((m) => m[1]!.split(" "));
    const named = new Set<string>();
    for (const words of lines) {
      const c = commandOf(words);
      expect(c, words.join(" ")).toBeDefined();
      named.add(c!.name);
      for (const w of words.slice(c!.words.length).filter((w) => w.startsWith("--"))) {
        const known = globalFlag(w) || c!.params.some((p) => !p.positional && `--${p.name}` === w);
        expect(known, `${w} on rightnow ${c!.name}`).toBe(true);
      }
    }
    // Never the list of runs: after an error the agent keeps the run the person named.
    expect([...named].sort()).toEqual(["deploy", "doctor", "login", "run", "whoami"]);
    for (const prompt of [catalog.agent_prompt, catalog.agent_continue_prompt, catalog.agent_review_prompt]) {
      expect(prompt).toContain("Sign in only when it ends with error.code signed_out and human.action sign_in");
      expect(prompt).toContain("Only when error.retry_safe is true");
    }
    expect(catalog.agent_prompt).toContain("Confirm the original data.workspace.id");
    expect(catalog.agent_prompt).toContain("If data.started is present, a process is running.");
    expect(catalog.agent_prompt).toContain("Confirm the kit and model with me.");
    // A flag named in running text is one a command has too.
    const flags = new Set(catalog.commands.flatMap((c) => c.params.filter((p) => !p.positional).map((p) => `--${p.name}`)));
    for (const [w] of catalog.agent_prompt.matchAll(/--[a-z][a-z0-9-]*/g)) expect(globalFlag(w) || flags.has(w), w).toBe(true);
  });

  test("a command or flag the CLI does not have fails the build", () => {
    const without = (name: string, flag?: string) => ({
      ...catalog,
      commands: catalog.commands
        .filter((c) => flag !== undefined || c.name !== name)
        .map((c) => (c.name === name && flag ? { ...c, params: c.params.filter((p) => p.name !== flag) } : c)),
    });
    expect(() => agentPromptTemplate(without("deploy", "model"))).toThrow("--model");
    expect(() => agentPromptTemplate(without("deploy", "gpu"))).toThrow("--gpu");
    // The sign-in's wait is the result's own after_they_pressed, so the prompt names no login flag: the guard is held by another.
    expect(() => agentPromptTemplate(without("deploy", "allow-unread-gpus"))).toThrow("--allow-unread-gpus");
    expect(() => agentPromptTemplate(without("deploy", "no-send"))).toThrow("--no-send");
    expect(() => agentPromptTemplate(without("deploy", "workspace-id"))).toThrow("--workspace-id");
    expect(() => agentPromptTemplate(without("run", "workspace-id"))).toThrow("--workspace-id");
    expect(() => agentPromptTemplate(without("deploy"))).toThrow("deploy");
    expect(agentPromptTemplate(catalog)).toBe(catalog.agent_prompt);
  });

  test("the page fills in the run and the model, and deploy's kit lands in the folder the CLI's own next step names", () => {
    expect(catalog.agent_prompt).toContain("{run}");
    expect(catalog.agent_prompt).toContain("{model}");
    expect(prompt).not.toMatch(/\{run\}|\{model\}/);
    expect(prompt).toContain(`rightnow deploy ${RUN} --expect-kit KIT_ID --no-send --workspace-id WORKSPACE_ID --json`);
    // The report goes only on the person's own yes, and the line says so.
    expect(prompt).toContain(`my approval to send, use \`rightnow deploy ${RUN} --expect-kit KIT_ID --post --json\``);
    expect(prompt).toContain(runFolder(RUN));
    expect(prompt).toContain("the weights of Qwen/Qwen3-4B");
    expect(prompt).toContain(catalog.install.binary);
  });

  test("it keeps the safe order: ask, doctor, sign in, the run, one yes, the deploy loop and its ends, then the person's own start", () => {
    const order = [
      "Only if missing, ask",
      "`rightnow doctor --json`",
      "`rightnow whoami --json`",
      "`rightnow login --json`",
      `\`rightnow run ${RUN} --workspace-id WORKSPACE_ID --json\``,
      "Ask once before deployment",
      `\`rightnow deploy ${RUN} --expect-kit KIT_ID --no-send --workspace-id WORKSPACE_ID --json\``,
      "needs_model",
      "never download weights",
      "Exit 8",
      "data.lines",
      "Start the kit beside your server on port N?",
      "Never run it yourself",
    ];
    let at = -1;
    for (const part of order) {
      const i = prompt.indexOf(part);
      expect(i, part).toBeGreaterThan(at);
      at = i;
    }
    // The status read must never silently repeat the initial deployment.
    expect(prompt).toContain("needs_model");
    expect(prompt).toContain("next[0].argv for the same run with --resume-kit");
    expect(prompt).toContain("Never repeat deploy to read status.");
    for (const word of ["kit_os", "kit_does_not_fit", "error.hint", "Exit 3", "not_verified", "data.verdict", "data.port", "Roll back"]) expect(prompt, word).toContain(word);
    expect(prompt).not.toMatch(/`rightnow kit /);
    expect(prompt).toContain("never stop a server, and never move my traffic");
    expect(prompt).toContain("never send prompts, answers, keys, host names or file paths anywhere");
  });

  test("no prompt sends the person to the link that carries the sign-in code: each shows human.say word for word", () => {
    const all = { prompt: catalog.agent_prompt, review: catalog.agent_review_prompt, continue: catalog.agent_continue_prompt, start: START_WAY };
    for (const [name, text] of Object.entries(all)) expect(text, name).not.toContain("verification_uri_complete");
    for (const name of ["start", "prompt", "review", "continue"] as const) {
      expect(all[name], name).toContain("For data.method device, show human.say word for word.");
      expect(all[name], name).toContain("Never put the code in a link.");
      // The page the person opens is the bare one: they enter the code there, it never arrives filled in.
      expect(all[name], name).not.toContain("check the page shows the code");
    }
  });

  test("its words are plain: no semicolon, no long dash, nothing promised that is not built", () => {
    expect(prompt).not.toMatch(/[;–—]/);
    expect(prompt.toLowerCase()).not.toContain("coming soon");
    expect(prompt.toLowerCase()).not.toContain("replay");
  });
});

describe("the guide and the prompt that starts an optimization", () => {
  const texts = { guide: GUIDE, prompt: catalog.agent_start_prompt };

  /** Every `rightnow ...` line a text names, in backticks or in a fenced block, as its words. */
  function linesOf(text: string): string[][] {
    const inline = [...text.matchAll(/`rightnow ([^`]+)`/g)].map((m) => m[1]!);
    const fenced = [...text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].flatMap((m) => m[1]!.split("\n").filter((l) => l.startsWith("rightnow ")).map((l) => l.slice("rightnow ".length)));
    return [...inline, ...fenced].map((l) => l.trim().split(/\s+/));
  }

  test("the same guide has the same bytes when edited on Windows or built on Linux", () => {
    const lf = rawGuide.replaceAll("\r\n", "\n");
    const windows = lf.replaceAll("\n", "\r\n");
    const mixed = lf.replace("\n", "\r\n");
    for (const npm of [false, true]) for (const pypi of [false, true]) {
      const expected = guideText(lf, npm, pypi);
      for (const input of [windows, mixed]) expect(guideText(input, npm, pypi) === expected).toBe(true);
    }
    expect(guideText("line  \r\n\r\n  next\r\n", false)).toBe("line  \n\n  next\n");
  });

  test("npm's install line is in the guide only while npm serves this release; no marker ever prints", () => {
    const on = guideText(rawGuide, true);
    const off = guideText(rawGuide, false);
    expect(on).toContain("npm install -g rightnow-cli");
    expect(on).toContain("The CLI's only package is rightnow-cli on npm (the same as @rightnowai/cli). Install nothing else.");
    expect(off).not.toMatch(/\bnpm i(?:nstall)? /);
    expect(off).toMatch(/Install it with these lines only\.$/m);
    for (const text of [on, off, GUIDE, catalog.agent_guide]) expect(text).not.toContain("<!--");
    expect(npmChannel("2.1.1", null)).toBe(false);
    expect(npmChannel("2.1.1", "2.1.1")).toBe(true);
    expect(npmChannel("2.10.0", "2.9.3")).toBe(true);
    expect(npmChannel("2.1.0", "2.1.1")).toBe(false);
  });

  test("the guide and prompts name the same packages without authorizing another installer", () => {
    const both = guideText(rawGuide, true, true);
    const python = guideText(rawGuide, false, true);
    const names = "The CLI's only packages are rightnow-cli on npm (the same as @rightnowai/cli) and rightnow-cli on PyPI.";
    expect(both).toContain(names + " Install nothing else.");
    expect(python).toBe(guideText(rawGuide, false));
    expect(python).not.toMatch(/\bnpm i(?:nstall)? /);
    for (const text of [both, python, guideText(rawGuide, true), guideText(rawGuide, false)]) {
      expect(text).not.toMatch(/\b(?:pip|pipx|uv|uvx)\b|<!--|\{\{packageNames\}\}/);
    }
    for (const text of [GUIDE, catalog.agent_prompt, catalog.agent_review_prompt]) {
      expect(text).toContain(names);
      expect(text).toContain("Install nothing else.");
    }
  });

  test("the release file carries both from the same source the binary compiles in", async () => {
    const { WEB_GUIDE, GUIDE_URL, START_PROMPT } = await import("../src/agent/text.ts");
    expect(catalog.agent_guide).toBe(WEB_GUIDE);
    expect(catalog.agent_start_prompt).toBe(START_PROMPT);
    expect(catalog.agent_guide_url).toBe(GUIDE_URL);
    expect(GUIDE_URL).toBe("https://www.rightnowai.co/agents/optimize.md");
    expect(catalog.commands.map((c) => c.name)).toContain("guide");
  });

  test("every command the guide names is one the CLI has today, with only that command's flags", () => {
    const lines = linesOf(GUIDE);
    expect(lines.length).toBeGreaterThan(12);
    const named = new Set<string>();
    for (const words of lines) {
      // The installed capability check invokes the CLI with no subcommand.
      if (words[0] === "--json") {
        expect(words).toEqual(["--json"]);
        continue;
      }
      const c = commandOf(words);
      expect(c, words.join(" ")).toBeDefined();
      named.add(c!.name);
      for (const w of words.slice(c!.words.length).filter((w) => w.startsWith("--"))) {
        const known = globalFlag(w) || c!.params.some((p) => !p.positional && `--${p.name}` === w);
        expect(known, `${w} on rightnow ${c!.name}`).toBe(true);
      }
    }
    for (const name of ["doctor", "whoami", "login", "check", "runs", "run", "kit pull", "kit check", "kit warm", "kit verify", "kit serve", "kit rollback"]) expect(named.has(name), name).toBe(true);
    // The exact optimize line comes from the approved check. A static example would omit the selection it binds.
    expect(commandOf(["optimize"])?.name).toBe("optimize");
    expect(named.has("optimize")).toBe(false);
    expect(GUIDE).toContain("Never build an optimize command yourself.");
    const flags = new Set(catalog.commands.flatMap((c) => c.params.filter((p) => !p.positional).map((p) => `--${p.name}`)));
    for (const [w] of GUIDE.matchAll(/(?<![\w-])--[a-z][a-z0-9-]*/g)) expect(globalFlag(w) || flags.has(w), w).toBe(true);
  });

  test("it goes in the order of the road: install, sign in, find, one yes to measure, yours today, the owner's Start, wait, GPU machine, pull, check, weights, warm, verify, send, serve line, report", () => {
    const order = [
      "## 1. Install the CLI",
      catalog.install.binary,
      "`rightnow whoami --json`",
      "Otherwise stop unless error.code is signed_out and human.action is sign_in.",
      "`rightnow login --json`",
      "Then data.workspace of the login is the one to confirm",
      "`rightnow doctor --json`",
      "`rightnow detect --url ENGINE --json`",
      "## 4. Measure yours today, after one yes",
      "`rightnow bench --url ENGINE --model SERVED_NAME --json --out yours-today.json`",
      "`rightnow catalog --json`",
      "`rightnow check ORG/NAME --gpu KINDS --count N --workspace-id WORKSPACE_ID --dry-run --json`",
      "Show data.ask and data.body and wait.",
      "`rightnow check ORG/NAME --gpu KINDS --count N --workspace-id WORKSPACE_ID --body-sha256 SHA --json`",
      "only as the preview's data.if_yes gives it, once after a yes.",
      "Use the check's exact rightnow optimize step once, from next now or from data.if_yes after the person's yes.",
      "includes --workspace-id and --check-sha256.",
      "Require --start-only.",
      "Stop if a chosen --revision is missing.",
      "`rightnow runs --workspace-id WORKSPACE_ID --json`",
      "`rightnow run RUN --workspace-id WORKSPACE_ID --wait --until done --news-exit 0 --json`",
      "## 7. On the GPU machine",
      "`rightnow kit pull RUN --dir ~/rightnow/RUN --expect-kit KIT_ID --workspace-id WORKSPACE_ID --json`",
      "`rightnow kit check KIT --json`",
      "Never download weights",
      "Ask before using idle GPUs or serving.",
      "`rightnow kit warm KIT --model MODEL_DIR --json`",
      "`rightnow kit verify KIT --model MODEL_DIR --json`",
      "While running, poll `rightnow kit verify KIT --model MODEL_DIR --last --json`",
      "Only with explicit permission to send this report to this run",
      "`rightnow kit verify KIT --model MODEL_DIR --workspace SLUG --workspace-id WORKSPACE_ID --last --post --report-sha256 REPORT_SHA256 --json`",
      "`rightnow kit serve KIT --model MODEL_DIR --json`",
      "Never start it yourself",
      "## The report",
      "data.run_url",
    ];
    let at = -1;
    for (const part of order) {
      const i = GUIDE.indexOf(part, at + 1);
      expect(i, part).toBeGreaterThan(at);
      at = i;
    }
  });

  test("it installs only by the signed installers or npm's rightnow-cli, never by a switch that skips a check", () => {
    for (const line of [catalog.install.binary, catalog.install.powershell]) for (const text of [GUIDE, catalog.agent_guide]) expect(text).toContain(line);
    const npm = npmChannel(VERSION);
    expect(catalog.install.npm).toBe(npm ? "npm install -g rightnow-cli" : null);
    if (!npm) for (const text of [GUIDE, catalog.agent_guide, catalog.agent_prompt, catalog.agent_start_prompt]) expect(text).not.toMatch(/\bnpm i(?:nstall)? /);
    for (const text of Object.values(texts)) {
      expect(text).not.toMatch(/\b(?:pip|pipx|uv|uvx|brew|apt|conda)\b/);
      // The installers' own switches (a pinned --version, PowerShell's -Version, an install folder) never appear; a
      // command's own flag that only ends in "-version" (--engine-version) is not one of them.
      expect(text).not.toMatch(/ALLOW_UNSIGNED|ALLOW_OLD|BASE_URL|(?<![\w-])--version\b|(?<![\w-])-Version\b|install-dir|InstallDir/i);
      expect("curl ... | sh -s -- --version 2.5.0").toMatch(/(?<![\w-])--version\b/);
      // npm's only name here is the plain one: no bare `npm i -g rightnow`.
      expect(text).not.toMatch(/npm i(?:nstall)? -g rightnow(?!-cli)/);
    }
  });

  test("their words are plain and public: no semicolon, no long dash, no figure, no engine name", () => {
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).not.toMatch(/[;–—]/);
      // The engine's internal names are the release scan's own lists (scripts/words.mjs), so this file never spells them.
      expect([...scanText(text), ...scanAgentWords(text)], name).toEqual([]);
      expect(text.toLowerCase(), name).not.toMatch(/coming soon|replay/);
    }
  });

  test("the pasted prompt stays a page long: a rule of one step stands in that step of the guide", () => {
    // It was 35,614 characters on 21 December. A person pastes it, every public page carries it and an agent keeps it.
    expect(catalog.agent_start_prompt.length).toBeLessThan(6_500);
    expect(catalog.agent_short_prompt.length).toBeLessThan(1_600);
  });

  test("the copied starter names its three yeses with their bounds, and installs with nothing but RightNow's own lines", () => {
    const p = catalog.agent_start_prompt, three = p.slice(p.indexOf("I say yes to these three now."), p.indexOf("\n1. "));
    expect(three.match(/^- /gm)).toHaveLength(3);
    for (const bound of ["if it is missing or older than", "nothing else of mine and no file with keys or passwords", "time ten calls there"]) expect(three).toContain(bound);
    // Nobody is asked in advance for a Python that most never need: the lend asks for it where it is.
    expect(p).not.toContain("own Python");
    for (const command of [catalog.install.binary, catalog.install.powershell]) {
      expect(three).toContain(command);
      expect(p.split(command)).toHaveLength(2);
    }
    // No other address and no other installer stands in it.
    expect(p.match(/https?:\/\/[^\s`]+/g)!.every(u => u.startsWith("https://www.rightnowai.co/cli/install."))).toBe(true);
    // A yes for a lend is none of the three, and no yes of the three covers a private name.
    expect(p).toContain("Lending a computer always takes a yes of its own.");
    expect(p).toContain("Ask me first: before the name of a private model leaves");
  });

  test("the prompt keeps what only the person does, and brings every Never line with its first command", async () => {
    const { NEVER } = await import("../src/agent/text.ts");
    const p = catalog.agent_start_prompt;
    expect(p).not.toContain("--ours");
    for (const line of [
      "Run one rightnow command per line, without pipes.",
      "Only I press Authorize, say yes to lending a computer, press Start, pay, stop a run, start or stop a server, and accept changes to my code.",
      "Never ask for a password, key, token or card.",
      "Never send my prompts, weights, file paths or host names.",
      "Follow data.guide and data.never.",
      "My yes covers only the three things above.",
      "Unless stopped, run the line in next, unchanged, when offered.",
      "Never repeat an order.",
      "Never run next automatically after a stop.",
      "Never repeat the offer automatically.",
      "When I say that I pressed, run data.resume.",
      "Show me data.say whole and any data.question word for word.",
      "With data.if_yes, wait for my yes unless my approval above covers all of it. Then run data.if_yes unchanged.",
      "Show me the whole preview and data.ask. Only after my yes run its data.if_yes unchanged.",
    ]) expect(p.toLowerCase(), line).toContain(line.toLowerCase());
    for (const line of [
      "Never authorize, pay, accept terms or sign in for me, even in a browser.",
      "Never ask me for a password, key, token or card.",
      "Never send RightNow my prompts, weights, host names or file paths.",
      "Never quote a price or promise a speed-up.",
      "Only after I type yes, show me the exact line from the existing ready deployment or confirmed Serve preview for my own terminal.",
      "Preserve the original --dir and --model on a rightnow deploy RUN --start --yes line. Never run that line yourself.",
      "If deploy prints start_here instead, show me that exact line after my yes.",
      "Never stop a server or a serving kit. Only I stop it. Never move my traffic.",
      "Call nothing a gain without a confirmed measurement.",
      "If your own host refuses a rightnow command, stop and show me the exact line: an administrator may have to allow it. Never try it another way.",
    ]) expect(NEVER, line).toContain(line);
    expect(linesOf(p)).toEqual([["version", "--json"], ["guide", "--json"], ["prepare", "ORG/NAME", "--gpu", "here", "--json"], ["connect", "--status", "--json"], ["login", "--json"]]);
  });

  test("the prompt and the guide agree on starting a kit: the person runs the line in their own terminal, never the agent", async () => {
    const { NEVER } = await import("../src/agent/text.ts");
    // One source for the Never lines: the guide's first answer carries never.md whole, and the prompt starts with it.
    const p = NEVER, g = GUIDE;
    expect(NEVER).toContain("Never run that line yourself. If deploy prints start_here instead, show me that exact line after my yes.");
    expect(p).toContain("rightnow deploy RUN --start --yes");
    expect(g).toContain("Only after a typed yes show the exact line for the person's own terminal.");
    expect(g).toContain("Keep the exact start_beside or start_kit line in data.lines with its original --dir and --model.");
    expect(g).toContain("Use start_here instead when given");
    for (const text of [p, g]) {
      expect(text).toMatch(/[Nn]ever (run|start) (that|it) (line )?yourself/);
      expect(text).not.toMatch(/--start --yes(?: --json)?`? in a shell/);
    }
  });

  test("guides select the CLI before showing the first shell command", async () => {
    const { find } = await import("../src/commands.ts");
    const { parse } = await import("../src/core/args.ts");
    const guide = find(["guide"])!.cmd;
    const io = { out: () => {}, err: () => {}, json: false };
    const step = await guide.run(parse(["guide", "--step", "1"]), io);
    const texts = {
      step: step.text!, guide: GUIDE,
      review: catalog.agent_review_prompt, resume: catalog.agent_continue_prompt, deploy: catalog.agent_prompt,
    };
    for (const [name, text] of Object.entries(texts)) {
      const first = text.search(/\brightnow (?:--|[a-z]+\b)/);
      expect(first, name).toBeGreaterThan(0);
      const before = text.slice(0, first);
      expect(before, name).toMatch(/selected CLI's full path.*first/);
      expect(before, name).toMatch(/data\.executable/);
    }
  });

  test("rightnow guide hands an agent the one page and a person the prompt, in a terminal and over MCP, and needs no sign-in", async () => {
    const { find } = await import("../src/commands.ts");
    const { callTool } = await import("../src/mcp.ts");
    const { emit } = await import("../src/core/output.ts");
    const cmd = find(["guide"])!.cmd;
    expect(cmd.readOnly).toBe(true);
    const outs: string[] = [];
    const io = { out: (s: string) => outs.push(s), err: () => {}, json: false };
    const { parse } = await import("../src/core/args.ts");
    const r = await cmd.run(parse(["guide"]), io);
    const { sha256 } = await import("../src/agent/check.ts");
    // The whole guide and the prompt are longer than an agent reads at once: they stay in the catalog and in the steps.
    expect(r.data).toEqual({ guide: PAGE, never: NEVER, prompt: null, guide_url: catalog.agent_guide_url, guide_sha256: sha256(GUIDE) });
    // The dashboard consumes the exported catalog, not the in-memory builder.
    const exported = JSON.parse(readFileSync(join(import.meta.dir, "../docs/commands.json"), "utf8"));
    expect([exported.agent_guide, exported.agent_start_prompt]).toEqual([catalog.agent_guide, catalog.agent_start_prompt]);
    emit(io, r);
    // A person is handed the prompt to paste, and the agent it starts reads the guide by itself.
    expect(outs[0]!.startsWith("Paste this into your coding agent:\n\n")).toBe(true);
    expect(outs[0]).toContain(catalog.agent_short_prompt);
    expect(outs[0]).toContain("rightnow prepare ");
    expect(outs[0]).not.toContain(GUIDE.trimEnd());
    const mcp = (await callTool(cmd, {})) as { isError: boolean; structuredContent: { data: unknown } };
    expect(mcp.isError).toBe(false);
    // The same page in the words of a tool: a call where the shell has a line.
    expect(mcp.structuredContent.data).toEqual({ ...r.data as object, guide: callWords(MCP_PAGE, cmd), never: callWords(NEVER, cmd) });
    const refused = (await callTool(cmd, { run: "x" })) as { isError: boolean };
    expect(refused.isError).toBe(true);
  });

  test("the --json sentence names the human block and its words", () => {
    for (const word of ["human", "after_they_pressed", "wait_command", "approve_terminal", "sign_in", "pay", "link", "code"]) expect(catalog.json_flag).toContain(word);
    expect(catalog.json_flag).toContain("Do show_first before you run anything else and end your turn. Without it read error, then next.");
  });

  test("the words the site draws from the catalog keep its punctuation rules: no bare double hyphen, no en or em dash", () => {
    // The site copies this file whole and its word scan refuses a ` -- ` used as a dash, even in code (2.2.1 said
    // "Words after -- go to the engine" and could not be copied). A flag like --json is a word and stays.
    const strings: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(catalog);
    const bad = strings.filter((s) => /(^|[^\w-])--(?![\w-])/.test(s) || /[–—]/.test(s));
    expect(bad).toEqual([]);
  });
});

describe("what the contract, the catalog and the guide say alike", () => {
  const contract = readFileSync(join(import.meta.dir, "../contracts/cli-api.md"), "utf8");
  const markdown = readFileSync(join(import.meta.dir, "../docs/commands.md"), "utf8");
  const param = (command: string, name: string) => catalog.commands.find((c) => c.name === command)!.params.find((x) => x.name === name)!;

  test("a stop with Ctrl-C is exit 130, stopped, in the exit codes, the table, the --json sentence and the wait's outcome words", () => {
    expect(EXIT.stopped).toBe(130);
    expect(catalog.exit_codes).toContainEqual({ code: 130, name: "stopped" });
    expect(markdown).toContain("| 130 | `stopped` | Ctrl-C stopped a local follow, wait or benchmark. It did not stop the run. |");
    expect(catalog.json_flag).toContain("7 for timeout and 130 for stopped");
    expect(catalog.json_flag).toContain("a wait until done with data.outcome stopped");
    expect(param("run", "until").description).toContain("130 stopped");
    expect(contract).toContain("| `stopped` | 130 (`stopped`)");
    expect(GUIDE).toContain("130 means the wait was interrupted (Ctrl-C, data.outcome stopped)");
    // News of a run that goes on ends with 0 too: only the outcome beside it says that a kit is ready.
    expect(GUIDE).toContain("- 0 with kit_ready or verified means done.");
    expect(GUIDE).not.toContain("0 means kit_ready");
    expect(GUIDE).toContain("Resume the same wait only when the person wants to continue");
  });

  test("the wait and review guidance keeps agent decisions tied to the returned fields", () => {
    for (const text of [GUIDE, catalog.agent_prompt, catalog.agent_review_prompt, catalog.agent_continue_prompt, START_WAY]) {
      expect(text).toContain("If data.review_required is true on a run read, stop and review the original request");
      expect(text).toContain("Keep the original run arguments separate from the last accepted log cursor");
    }
    expect(param("run", "status-only").description).toContain("exit 3");
    expect(param("run", "status-only").description).toContain("review_required");
    expect(markdown).toContain("A review may still be required");
    expect(contract).toContain("even a one-second timeout");
    expect(contract).not.toContain("only a `timeout` past the 50 s cap");
  });

  test("the one wait line of a pay block is said once in the contract, and the --json sentence says where it stands", () => {
    expect(contract.split("rightnow run <id> --wait --until done --json").length - 1).toBe(1);
    expect(catalog.json_flag).toContain("The answer offers no wait, except the watch of a start_run in a shell: show_first has you start it in the background before the message. It only reads. Over MCP next is the short read of that same page: call it right after the message. A shell without background tasks runs human.after_they_pressed there. Else, only once they say that it is done, run human.after_they_pressed: its command, or its tool and arguments over MCP.");
  });

  test("guide --step and the MCP run wait of up to 600 s are kept, and named in the contract, the catalog and the guide", () => {
    expect(contract).toContain("**`rightnow guide --step N`** (`rightnow_guide {step: N}`, 1 to 11)");
    expect(param("guide", "step").description).toContain("one step, 1 to 11");
    expect(GUIDE).toContain("rightnow guide --step N --json");
    expect(contract).toContain(`**\`rightnow_run\` waits up to ${MCP_RUN_WAIT_MAX_S} s**`);
    expect(param("run", "wait").description).toContain(`up to ${MCP_RUN_WAIT_MAX_S} s`);
    expect(param("run", "timeout").description).toContain(`up to ${MCP_RUN_WAIT_MAX_S} s`);
    expect(GUIDE).toContain(`up to ${MCP_RUN_WAIT_MAX_S} s with timeout`);
  });

  test("a run in review names no person: the contract's review row says what the CLI says", () => {
    expect(contract).toContain("| `review` | RightNow | RightNow reviews a paid-for run before it starts, and nothing is charged until it starts |");
    expect(contract).not.toMatch(/person at RightNow reviews|nothing is taken until/);
  });

  test("a tool with no argument it needs leaves required out of its schema, and the contract says so", () => {
    expect(contract).toContain("a tool with none leaves `required` out");
    const tools = toolList() as { inputSchema: { required?: string[] } }[];
    expect(tools.some((t) => t.inputSchema.required === undefined)).toBe(true);
    for (const t of tools) if (t.inputSchema.required !== undefined) expect(t.inputSchema.required.length).toBeGreaterThan(0);
  });
});

describe("the help", () => {
  test("no summary or flag description names the engine's internal name, an internal word or another company", () => {
    // The help an agent reads (--help --json, the MCP tools) and the site's docs table are these strings. The names
    // themselves are the release scan's lists (scripts/words.mjs), so this file never spells them.
    const hits: string[] = [];
    for (const c of catalog.commands) {
      for (const [where, text] of [["summary", c.summary], ...c.params.map((p) => [`--${p.name}`, p.description])] as [string, string][]) {
        for (const [w] of [...scanText(text), ...scanAgentWords(text)]) hits.push(`${c.words.join(" ")} ${where}: ${w}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("the MCP tools the catalog publishes", () => {
  test("an agent can discover the full server's actual arguments without treating terminal flags as tool inputs", async () => {
    const reference = JSON.parse(readFileSync(join(import.meta.dir, "../docs/mcp-tools.json"), "utf8")) as {
      version: string; default_list: string[];
      tools: { name: string; inputSchema: { properties: Record<string, unknown>; required?: string[]; dependentRequired?: Record<string, string[]> } }[];
    };
    const listed = await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }) as { result: { tools: typeof reference.tools } };
    expect(reference.version).toBe(VERSION);
    expect(reference.tools).toEqual(listed.result.tools);
    // The ones that `rightnow mcp` lists, each of them a tool of the reference.
    const short = await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, {}, WAY_LIST) as typeof listed;
    expect(reference.default_list).toEqual(short.result.tools.map(t => t.name));
    expect(reference.tools.map(t => t.name)).toEqual(expect.arrayContaining(reference.default_list));
    const schemas = Object.fromEntries(reference.tools.map(t => [t.name, t.inputSchema]));
    const params = schemas.rightnow_run!.properties;
    for (const name of ["profile", "resume", "save-resume", "agent-config", "watch", "open"]) {
      expect(Object.hasOwn(params, name), name).toBe(false);
      expect(catalog.commands.find(c => c.name === "run")!.params.some(p => p.name === name)).toBe(true);
    }
    expect(schemas.rightnow_check!.properties).toMatchObject({
      count: { type: "integer", minimum: 1, maximum: 64 },
      "target-ms": { type: "number", minimum: 0.1, maximum: 1000 },
      "at-load": { type: "integer", minimum: 1, maximum: 256 },
    });
    expect(schemas.rightnow_kit_pull!.required).toContain("dir");
    expect(schemas.rightnow_kit_pull!.dependentRequired ?? {}).not.toHaveProperty("workspace");
    expect(schemas.rightnow_deploy!.dependentRequired).toMatchObject({ "resume-kit": ["dir", "model"] });
    expect(schemas).not.toHaveProperty("rightnow_profile_save");
    expect(schemas).not.toHaveProperty("rightnow_check_preview");
  });

  test("readers can distinguish terminal-only flags, required tool arguments and whole numbers", () => {
    const md = catalogMarkdown(catalog);
    const section = (command: string) => md.split("\n## ").find(s => s.startsWith("rightnow " + command + "\n"))!;
    const row = (command: string, name: string) => section(command).split("\n").find(s => s.startsWith("| `--" + name + "` |"))!;
    expect(md).toContain("(mcp-tools.json)");
    expect(md).toContain("tools/list");
    for (const name of ["resume", "save-resume", "agent-config", "profile", "open", "watch"]) {
      expect(row("run", name), name).toContain("| Terminal only |");
    }
    expect(row("run", "wait")).toContain("| Optional | Optional |");
    expect(row("kit pull", "dir")).toContain("| Optional | Required |");
    expect(row("check", "count")).toContain("| Optional | Optional integer |");
    expect(row("check", "target-ms")).toContain("| number | Optional | Optional |");
  });

  test("each one is a tool the server lists, and a command that runs only in the person's own terminal publishes none", async () => {
    // What the server itself answers to tools/list and to a call of a name it does not serve.
    const listed = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    const served = listed.result.tools.map((t) => t.name).sort();
    const published = catalog.commands.flatMap((c) => (c.mcp_tool ? [c.mcp_tool] : [])).sort();
    expect(published).toEqual(served);
    // setup agent adds the skill only from the person's own terminal: the server answers no tool for it, so an agent
    // that reads the catalog is never sent to one.
    const setup = catalog.commands.find((c) => c.name === "setup agent")!;
    expect(setup.mcp_tool).toBeNull();
    const call = (await handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "rightnow_setup_agent", arguments: {} } })) as { error?: { message: string } };
    expect(call.error?.message).toStartWith("Unknown tool rightnow_setup_agent. ");
    // The docs page says the same.
    const section = catalogMarkdown(catalog).split("\n## ").find((s) => s.startsWith("rightnow setup agent\n"))!;
    expect(section).toContain("No MCP tool.");
  });

  test("the terminal and MCP effects match their own entry points", () => {
    const sections = catalogMarkdown(catalog).split("\n## ");
    const tools = toolList() as { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
    for (const tool of tools) {
      const command = catalog.commands.find(c => c.mcp_tool === tool.name)!;
      const section = sections.find(s => s.startsWith("rightnow " + command.name + "\n"))!;
      expect(section).toContain(`MCP tool \`${tool.name}\``);
      if (tool.annotations.readOnlyHint) expect(section).toContain(`MCP tool \`${tool.name}\` is read-only.`);
      else expect(section).not.toContain(`MCP tool \`${tool.name}\` is read-only.`);
      expect(section.includes("marked as potentially destructive"), command.name).toBe(tool.annotations.destructiveHint);
      if (["kit serve", "kit rollback"].includes(command.name)) {
        expect(command.changes_machine).toBe(true);
        expect(section).toContain("The terminal command can change this machine.");
        expect(tool.annotations.readOnlyHint).toBe(true);
      }
    }
  });
});
