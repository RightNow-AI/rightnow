// The suite runs the same inside a coding agent's shell as on CI: these tests set the agent-shell variables themselves.
delete process.env.AI_AGENT;
delete process.env.CLAUDECODE;
// The host an agent runs in names a sign-in's label (core/agent.ts hostLabel): the suite runs as a plain terminal.
delete process.env.TERM_PROGRAM;
delete process.env.CURSOR_TRACE_ID;
delete process.env.CODEX_SANDBOX;
delete process.env.CODEX_SANDBOX_NETWORK_DISABLED;
// No test ever talks to RightNow's own API, and so none can reach a real sign-in page or a real browser:
// a test that sets no API address gets one on this machine that answers nothing, and against a loopback API the CLI
// opens no browser on any platform (auth/browser.ts openerAllowed). Every spawned CLI inherits this.
if (process.env.RIGHTNOW_API_URL === undefined || process.env.RIGHTNOW_API_URL === "") process.env.RIGHTNOW_API_URL = "http://127.0.0.1:9";
