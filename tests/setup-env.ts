// A test's own time limit is set where its work needs it. The default (5 s) only catches a hang, and on a busy shared
// runner a sign-in test that spawns the CLI twice can take longer than that without anything being wrong. bun resets
// each test file to its own 5 s default, so a setDefaultTimeout here never reaches them: the suite runs with
// `bun test --timeout 20000` (package.json's test script and CI).

// The suite runs the same inside a coding agent's shell as on CI: these tests set the agent-shell variables themselves.
delete process.env.AI_AGENT;
delete process.env.CLAUDECODE;
// Bun can keep using an inherited proxy for fetch after deletion. Clear its value first.
for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY"]) {
  for (const key of [name, name.toLowerCase()]) {
    process.env[key] = "";
    delete process.env[key];
  }
}
// The host an agent runs in names a sign-in's label (core/agent.ts hostLabel): the suite runs as a plain terminal.
delete process.env.TERM_PROGRAM;
delete process.env.CURSOR_TRACE_ID;
delete process.env.CODEX_SANDBOX;
delete process.env.CODEX_SANDBOX_NETWORK_DISABLED;
for (const name of ["CLINE_ACTIVE", "CODEX_THREAD_ID", "CURSOR_AGENT", "GEMINI_CLI", "GOOSE_TERMINAL", "OPENCODE", "VSCODE_PID",
  "COPILOT_AGENT_SESSION_ID", "COPILOT_CLI", "OPENCODE_TERMINAL", "CLAUDE_CODE_CHILD_SESSION"]) delete process.env[name];
// setup agent puts the skill under CLAUDE_CONFIG_DIR when it is set: a spawned setup never reads the person's own folder.
delete process.env.CLAUDE_CONFIG_DIR;
// No test ever talks to RightNow's own API, and so none can reach a real sign-in page or a real browser:
// a test that sets no API address gets one on this machine that answers nothing, and against a loopback API the CLI
// opens no browser on any platform (auth/browser.ts openerAllowed). Every spawned CLI inherits this.
if (process.env.RIGHTNOW_API_URL === undefined || process.env.RIGHTNOW_API_URL === "") process.env.RIGHTNOW_API_URL = "http://127.0.0.1:9";
// A test that hands a command an environment of its own leaves that address out, and the command then means the real one: nothing leaves for it.
const leaves = globalThis.fetch;
globalThis.fetch = Object.assign((async (input, init) => {
  const at = new URL(input instanceof Request ? input.url : String(input)).hostname;
  if (at === "rightnowai.co" || at.endsWith(".rightnowai.co")) throw new TypeError(`no test asks ${at}`);
  return await leaves(input, init);
}) as typeof fetch, { preconnect: leaves.preconnect });
// Chance spreads the pauses between tries (api/client.ts spreadMs). Here each one is as long as it says, so a test reads it
// exactly. A test of the spread sets its own draw. A CLI that a test starts as a program of its own still draws by chance.
const { spread } = await import("../src/core/clock.ts");
spread.draw = (asked) => (asked ? 0 : 0.5);
// The computer that runs the suite may keep ordinary users from closing off a program, and connect, check and doctor say so of
// it. A test plays a computer of its own: without a setting that it names there is none. What stands in a file is still read as it is.
const { afterEach, beforeEach, mock } = await import("bun:test"), allowed = { ...await import("../src/own/allowed.ts") };
mock.module("../src/own/allowed.ts", () => ({ ...allowed,
  wallHint: (platform?: string, read?: (path: string) => string) => (read ? allowed.wallHint(platform, read) : null) }));
// All files of a run share their modules. So each test and each file begins with the road of a person's own program as a release ships with it.
// A container of .github/test-linux.sh has this file and src alone, so it asks for no helper beside it.
const { THEIR_PROGRAM } = await import("../src/opening.ts"), road = await import("../src/own/ship.ts");
const asReleased = () => {
  road.ORIGINAL.open = THEIR_PROGRAM;
  Object.defineProperty(road.PROGRAM_DOOR, "open", { value: false, writable: true, configurable: true, enumerable: true });
  road.PROGRAM_DOOR.shown = false;
};
// A test can start a program of its own with this file in front of it. There is no runner then, and no test to begin.
try { for (const each of [beforeEach, afterEach]) each(asReleased); } catch { asReleased(); }
// A file with an await of its own at the top is a module, and this says so.
export {};
