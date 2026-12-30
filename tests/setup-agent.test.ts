import { describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pendingHere, PLAIN_SCOPE } from "../src/auth/login.ts";
import { REQUEST_SCOPE } from "../src/auth/session.ts";
import { store } from "../src/auth/store.ts";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import { humanLines, nextStep, personHint, type Io, type Result } from "../src/core/output.ts";
import { marks, paintLines } from "../src/core/style.ts";
import { VERSION } from "../src/core/version.ts";
import { CLI_PATH, NEVER } from "../src/agent/text.ts";
import { toolList } from "../src/mcp.ts";
import { pathNotice, placeSkill, REAL_SETUP, renameInto, setupAgent, setupHome, signInHere, signInLines, skillBody, skillInPlace, skillOlder, type SetupDeps, type SetupSystem } from "../src/setup/agent.ts";
import { fakeApi } from "./fake-api.ts";

test("setup names the earlier copy and quotes the one line to prefer ours", () => {
  const sys = { ...REAL_SETUP, platform: "linux" as const, env: {}, bin: "/opt/my tools/rightnow", which: () => "/usr/bin/rightnow" };
  const notice = pathNotice(sys);
  expect(notice[0]).toContain("/usr/bin/rightnow");
  expect(notice.at(-1)).toBe("export PATH='/opt/my tools':\"$PATH\"");
  expect(pathNotice({ ...sys, which: () => sys.bin })).toEqual([]);
  expect(pathNotice({ ...sys, platform: "win32", bin: "C:\\Sam's tools\\rightnow.exe" }).at(-1)).toBe("$env:Path = 'C:\\Sam''s tools;' + $env:Path");
});

// Setup only changes the selected skill, and repeats safely.

const HOME = "/srv/test-home";
const DIR = join(HOME, ".claude", "skills", "rightnow");
const FILE = join(DIR, "SKILL.md");
const SELECT_COPY = "Check that your shell uses the RightNow copy you chose.";
const TOKEN = "at_" + "s1e2t3u4".repeat(6);

/** An errno error as node:fs throws it. */
const errno = (code: string, syscall = "rename") => Object.assign(new Error(`${code}: x`), { code, syscall });

function fakeSystem(o: { onPath?: string[]; dirs?: string[]; folders?: string[]; files?: Record<string, string>; links?: string[]; env?: Record<string, string>; stdinTty?: boolean; bin?: string; platform?: string; unwritable?: string[]; placeError?: string; cwd?: string } = {}) {
  const files = new Map(Object.entries(o.files ?? {}));
  const placed: string[] = [];
  const removed: string[] = [];
  const swept: string[] = [];
  const kind = (path: string): "file" | "folder" | null => {
    if (files.has(path)) return "file";
    const folder = (o.dirs ?? []).some((d) => join(HOME, d) === path) || (o.folders ?? []).includes(path) || [...files.keys()].some((f) => f.startsWith(path + sep));
    return folder ? "folder" : null;
  };
  const sys: SetupSystem = {
    home: HOME,
    env: o.env ?? {},
    bin: o.bin ?? "rightnow",
    platform: o.platform ?? "linux",
    which: (cmd) => ((o.onPath ?? []).includes(cmd) ? `/usr/bin/${cmd}` : null),
    exists: (path) => kind(path) !== null,
    kind,
    isLink: (path) => (o.links ?? []).includes(path),
    read: (path) => files.get(path) ?? null,
    writable: (path) => !(o.unwritable ?? []).includes(path),
    placeFile: (path, body) => {
      if (o.placeError) throw errno(o.placeError);
      placed.push(path);
      files.set(path, body);
    },
    removeFile: (path) => {
      removed.push(path);
      files.delete(path);
    },
    sweep: (dir) => void swept.push(dir),
    stdinTty: () => o.stdinTty ?? true,
    cwd: () => o.cwd ?? "/srv/proj",
  };
  return { sys, files, placed, removed, swept };
}

const io = (o: Partial<Io> = {}): Io => ({ out: () => {}, err: () => {}, json: false, entry: "shell", tty: { out: true, err: true }, ...o });

describe("Claude setup reads the whoami result before offering sign-in", () => {
  const acme = { name: "Acme", id: "ws_sample", slug: "acme" };
  const owner = { workspace: acme, can_request: true };
  const modes = ["terminal", "json"] as const;
  type Mode = (typeof modes)[number] | "dry";
  type Identity = { workspace: { id?: string | null; name: string | null; slug: string | null }; can_request: boolean; kit_key?: { run: null } };
  const human = { action: "sign_in" as const, link: "https://example.invalid", say: "Sign in", wait_command: "rightnow login --json" };

  // Keep the setup adapter in the test. Stubbing deps.me would skip realMe entirely.
  async function setupWith(read: Identity | CliError, mode: Mode) {
    const { find } = await import("../src/commands.ts");
    const starts: (string | null)[] = [];
    const spy = spyOn(find(["whoami"])!.cmd, "run").mockImplementation(async () => {
      if (read instanceof CliError && !starts.length) throw read;
      return { command: "whoami", data: starts.length ? owner : read };
    });
    try {
      const args = parse(["--workspace", "acme", ...(mode === "dry" ? ["--dry-run"] : [])], new Set(["dry-run"]));
      const result = await setupAgent(args, io({ json: mode === "json" }), {
        sys: fakeSystem({ dirs: [".claude"] }).sys,
        signIn: async (_, workspace) => { starts.push(workspace); },
      });
      if (mode === "dry") expect(spy).not.toHaveBeenCalled();
      else expect(spy).toHaveBeenCalled();
      return { result, starts };
    } finally {
      spy.mockRestore();
    }
  }

  test("missing or unusable API ID leaves only the workspace lookup, never an unscoped check", async () => {
    for (const id of [null, "", "wrong shape", "w".repeat(65)]) {
      const { result, starts } = await setupWith({ workspace: { ...acme, id }, can_request: false }, "terminal");
      expect(result.text).toContain("Confirm the workspace ID and slug before checking a model.");
      expect(result.text).toContain("Next: rightnow whoami --json");
      expect(result.text).not.toContain("rightnow check ");
      expect(result.next).toBeUndefined();
      expect(starts).toEqual([]);
    }
  });

  test("a preview skips whoami even with a signed-in workspace", async () => {
    const { result, starts } = await setupWith(owner, "dry");
    expect(starts).toEqual([]);
    expect(result.data).toMatchObject({ dry_run: true, signed_in: null, workspace: null });
    expect(result.next).toBeUndefined();
  });

  for (const mode of modes) {
    test(`signed out with a sign-in handoff, ${mode}`, async () => {
      const { result, starts } = await setupWith(new CliError("signed_out", "No saved sign-in", "auth", undefined, { human }), mode);
      expect(starts).toEqual(mode === "terminal" ? ["acme"] : []);
      expect(result.data).toMatchObject({ signed_in: mode === "terminal", sign_in_error: null });
      if (mode === "terminal") expect(result.data).toMatchObject({ sign_in_reused: false });
      expect(result.next?.map(n => n.argv)).toEqual(mode === "json" ? [["rightnow", "login", "--workspace", "acme", "--json"]] : undefined);
      expect(result.exit).toBeUndefined();
    });

    for (const error of [
      new CliError("signed_out", "No sign-in handoff", "auth"),
      new CliError("signed_out", "Unexpected exit class", "network", undefined, { human }),
      new CliError("token_expired", "This sign-in expired", "auth"),
      new CliError("token_expired", "Expired after retry", "auth", undefined, { human }),
      new CliError("other_api", "Different RightNow address", "auth"),
      new CliError("other_workspace", "Workspace changed", "auth", undefined, { next: [nextStep(["login"], null, { new: true, request: true })] }),
      new CliError("forbidden", "Access refused", "auth"),
      new CliError("insufficient_scope", "Missing permission", "auth"),
      new CliError("insufficient_scope", "Permission requires approval", "auth", undefined, { next: [nextStep(["login"], null, { request: true })] }),
      new CliError("keychain_unread", "Sign-in unavailable", "auth"),
      new CliError("network", "Read did not finish", "network"),
      new CliError("account_held", "Account unavailable", "refused"),
    ]) {
      test(`preserve ${error.code} (${error.message}), ${mode}`, async () => {
        const { result, starts } = await setupWith(error, mode);
        expect(starts).toEqual([]);
        expect(result.data).toMatchObject({ signed_in: null, sign_in_error: error.code });
        expect(result.exit).toBe(error.exit);
        expect(result.next).toEqual(error.code === "other_workspace" ? undefined : error.next);
        expect(result.text).toContain(error.message);
        expect(result.text).not.toContain("Next: rightnow check ");
      });
    }

    for (const can_request of [false, true]) {
      test(`already signed in with can_request=${can_request}, ${mode}`, async () => {
        const { result, starts } = await setupWith({ workspace: acme, can_request }, mode);
        expect(starts).toEqual([]);
        expect(result.data).toMatchObject({ signed_in: true, can_request, sign_in_reused: true, sign_in_error: null, other_workspace: false });
        expect(result.text).toContain("Signed in. You use the Start page. --request is for withdrawal.");
        // Ordinary access is no lack: a person presses Start.
        expect(result.text).not.toContain("Cannot request");
        expect(result.next).toBeUndefined();
        if (mode === "terminal") expect(result.text).toContain("Next: rightnow check ORG/NAME --gpu KIND --workspace-id ws_sample");
      });
    }

    test(`a kit key does not offer a model check or permission change, ${mode}`, async () => {
      const { result, starts } = await setupWith({ workspace: acme, can_request: false, kit_key: { run: null } }, mode);
      expect(starts).toEqual([]);
      expect(result.data).toMatchObject({ signed_in: true, can_request: false, kit_only: true, sign_in_reused: true });
      expect(result.text).toContain("Key for a server. Downloads only.");
      expect(result.text).not.toContain("rightnow check ");
      expect(result.text).not.toContain("rightnow login");
      expect(result.next).toBeUndefined();
    });

    test(`another workspace requires a separate choice, ${mode}`, async () => {
      const { result, starts } = await setupWith({ workspace: { name: "Other", slug: "other" }, can_request: true }, mode);
      expect(starts).toEqual([]);
      expect(result.data).toMatchObject({ signed_in: true, other_workspace: true });
      expect(result.text).not.toContain("Next: rightnow check ");
      expect(result.next).toBeUndefined();
      expect(result.text).not.toContain("Next: rightnow login");
    });

    // whoami normalizes a missing workspace into an object with null fields.
    for (const workspace of [{ name: null, slug: null }, { name: "Acme", slug: null }]) {
      test(`a missing ${workspace.name ? "slug" : "workspace"} never triggers a new sign-in, ${mode}`, async () => {
        const { result, starts } = await setupWith({ workspace, can_request: false }, mode);
        expect(starts).toEqual([]);
        expect(result.data).toMatchObject({ signed_in: true, other_workspace: false, can_request: false, workspace_unverified: true });
        expect(result.text).toContain("Could not confirm workspace acme");
        expect(result.text).not.toContain("rightnow check ");
        expect(result.next).toBeUndefined();
      });
    }
  }
});

const signedIn = async () => ({ workspace: "Acme", id: "ws1", slug: "acme", can_request: true });
const m = marks();
/** The stamp line of a skill, whatever it carries. */
const STAMP_LINE = /<!-- written by rightnow setup agent [^\n]* -->/;
/** Our own skill as an older CLI wrote it: its stamp names its version and no hash, as every CLI before the hash wrote it. */
const older = (version: string): string => skillBody().replace(STAMP_LINE, `<!-- written by rightnow setup agent ${version} -->`).replace("# RightNow", "# RightNow old");
const OLD = older("2.4.0");

describe("the skill", () => {
  test("it carries the guide's Never lines word for word, from the same constant, and the CLI's version", () => {
    expect(skillBody()).toContain(NEVER);
    // An ended run, a result without a kit and an unknown ending can share exit 9.
    for (const outcome of ["0 kit_ready or verified", "3 no_gain", "1 failed", "9 ended or still", "data.kit_not_taken", "6 payment", "7 timeout", "130 stopped"]) {
      expect(skillBody()).toContain(outcome);
    }
    // News of a run that goes on ends with 0 as well, so 0 alone is never read as a ready kit.
    expect(skillBody()).toContain("gpu_started or first_faster (0 too: the run goes on, so say data.say word for word and run next)");
    expect(skillBody()).not.toContain("quote ended");
    expect(skillBody()).toMatch(new RegExp(`<!-- written by rightnow setup agent ${VERSION.replace(/[.]/g, "\\.")} sha256:[0-9a-f]{64} -->`));
    expect(skillBody().startsWith("---\nname: rightnow\n")).toBe(true);
  });

  test("added, then already set: the second run moves nothing", () => {
    const { sys, files, placed } = fakeSystem({ dirs: [".claude"] });
    expect(placeSkill(sys, "add").state).toBe("added");
    expect(files.get(FILE)).toBe(skillBody());
    expect(placeSkill(sys, "add").state).toBe("already");
    expect(placed).toEqual([FILE]);
  });

  test("it names the full path of the CLI that writes it: the agent that reads it never saw the installer's output", () => {
    const BIN = "/opt/rn/bin/rightnow";
    const { sys, files } = fakeSystem({ dirs: [".claude"], bin: BIN });
    expect(placeSkill(sys, "add").state).toBe("added");
    expect(files.get(FILE)).toBe(skillBody(VERSION, BIN));
    expect(files.get(FILE)).toContain(`Call rightnow by its full path, \`${BIN}\`, for every command, even when rightnow is found on PATH`);
    expect(placeSkill(sys, "add").state).toBe("already");
    // The same CLI run from another path rewrites its own skill with that path: it was never edited by hand.
    const moved = fakeSystem({ dirs: [".claude"], files: { [FILE]: skillBody(VERSION, BIN) }, bin: "/home/user/.local/bin/rightnow" });
    expect(skillInPlace(moved.sys)).toEqual({ from: VERSION, differentSetup: true });
    expect(moved.placed).toEqual([]);
    expect(placeSkill(moved.sys, "add").state).toBe("updated");
    expect(skillInPlace(moved.sys)).toEqual({ from: VERSION });
    expect(moved.files.get(FILE)).toContain("by its full path, `/home/user/.local/bin/rightnow`, for every command");
    // A path that cannot fit in a code span falls back to the same selection rule.
    const odd = skillBody(VERSION, "/opt/a`b\nc/rightnow");
    expect(odd).toContain(CLI_PATH);
    expect(odd).not.toContain("a`b");
  });

  test("our own older skill is updated and names the version it came from", () => {
    const { sys } = fakeSystem({ files: { [FILE]: OLD } });
    expect(placeSkill(sys, "add")).toMatchObject({ state: "updated", from: "2.4.0" });
    // One an older CLI stamped with its hash, untouched since: updated the same way.
    const hashed = fakeSystem({ files: { [FILE]: skillBody("2.6.13") } });
    expect(placeSkill(hashed.sys, "add")).toMatchObject({ state: "updated", from: "2.6.13" });
    expect(hashed.files.get(FILE)).toBe(skillBody());
  });

  test("our own skill edited by hand is kept as it is: never overwritten, never removed", () => {
    // kept_changed, not kept_theirs: the file is ours, edited since, so --force may replace it (a file the person wrote never).
    for (const edited of [skillBody() + "\nmy own line\n", skillBody("2.6.13").replace("# RightNow", "# RightNow\n\nOur engine serves on port 8000.")]) {
      const { sys, files, placed, removed } = fakeSystem({ files: { [FILE]: edited } });
      expect(placeSkill(sys, "add")).toMatchObject({ state: "kept_changed", path: FILE });
      expect(placeSkill(sys, "plan")).toMatchObject({ state: "kept_changed" });
      expect(placeSkill(sys, "remove")).toMatchObject({ state: "kept_changed" });
      expect([placed, removed]).toEqual([[], []]);
      expect(files.get(FILE)).toBe(edited);
    }
  });

  test("a file the person wrote, or a link, is left exactly as it is", () => {
    for (const o of [{ files: { [FILE]: "my own notes" } }, { links: [DIR] }, { links: [FILE], files: { [FILE]: skillBody() } }]) {
      const { sys, placed, removed } = fakeSystem(o);
      expect(placeSkill(sys, "add").state).toBe("kept_theirs");
      expect(placeSkill(sys, "remove").state).toBe("kept_theirs");
      expect(placed).toEqual([]);
      expect(removed).toEqual([]);
    }
  });

  test("only SKILL.md is ever written or deleted: a file the person keeps beside it stays", () => {
    const NOTES = join(DIR, "notes.md");
    const { sys, files, placed, removed } = fakeSystem({ files: { [FILE]: OLD, [NOTES]: "mine" } });
    expect(placeSkill(sys, "add").state).toBe("updated");
    expect(placeSkill(sys, "remove").state).toBe("removed");
    expect(placed).toEqual([FILE]);
    expect(removed).toEqual([FILE]);
    expect(files.get(NOTES)).toBe("mine");
  });

  test("--remove takes away only what it wrote; a dry run changes nothing", () => {
    const mine = fakeSystem({ files: { [FILE]: skillBody() } });
    expect(placeSkill(mine.sys, "remove").state).toBe("removed");
    expect(mine.files.has(FILE)).toBe(false);
    const none = fakeSystem();
    expect(placeSkill(none.sys, "remove").state).toBe("absent");
    const plan = fakeSystem({ dirs: [".claude"] });
    expect(placeSkill(plan.sys, "plan").state).toBe("planned");
    expect(plan.placed).toEqual([]);
  });
});

describe("the command", () => {
  test("only from the person's own shell, and never an MCP tool", async () => {
    const { sys } = fakeSystem({ dirs: [".claude"] });
    const e = await setupAgent(parse([]), io({ entry: "mcp" }), { sys, me: signedIn }).catch((x) => x);
    expect(e.code).toBe("usage");
    expect(toolList().map((t) => (t as { name: string }).name)).not.toContain("rightnow_setup_agent");
  });

  test("off a terminal (an agent's shell, a pipe) it adds, updates and removes nothing; a dry run still answers", async () => {
    for (const files of [{}, { [FILE]: OLD }, { [FILE]: skillBody() }]) {
      for (const args of [[], ["--remove"]]) {
        const { sys, placed, removed } = fakeSystem({ env: { CLAUDECODE: "1" }, dirs: [".claude"], files, stdinTty: false });
        let asked = false;
        const e = await setupAgent(parse(args, new Set(["dry-run", "remove"])), io({ tty: { out: false, err: false } }), { sys, me: signedIn, signIn: async () => void (asked = true) }).catch((x) => x);
        expect(e.code).toBe("setup_needs_terminal");
        expect(e.exit).toBe("refused");
        expect([placed, removed, asked]).toEqual([[], [], false]);
      }
    }
    const { sys, placed } = fakeSystem({ env: { CLAUDECODE: "1" }, dirs: [".claude"], stdinTty: false });
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys, me: signedIn });
    expect(dry.data).toMatchObject({ skill: { state: "planned" }, dry_run: true });
    expect(placed).toEqual([]);
  });

  test("on Windows with no terminal on stdin (Git Bash's own window), the person is told where it runs: Windows Terminal", async () => {
    const refused = async (o: Parameters<typeof fakeSystem>[0]) => {
      const { sys, placed } = fakeSystem({ dirs: [".claude"], stdinTty: false, ...o });
      const e = await setupAgent(parse([]), io(), { sys, me: signedIn }).catch((x) => x);
      expect(e.code).toBe("setup_needs_terminal");
      expect(placed).toEqual([]);
      const shown = personHint(e, "setup agent");
      for (const line of shown.split("\n")) expect([...line].length).toBeLessThanOrEqual(78);
      return shown.replace(/\s*\n\s*/g, " ");
    };
    expect(await refused({ platform: "win32" })).toBe("Nothing was changed. Git Bash's own window gives rightnow no terminal: run rightnow setup in Windows Terminal.");
    // Anywhere else, and in a coding agent's shell on Windows, the code's own sentence.
    for (const o of [{ platform: "linux" }, { platform: "win32", env: { CLAUDECODE: "1" } }]) expect(await refused(o)).toBe("Nothing was changed. Run rightnow setup in your own terminal.");
  });

  test("a coding agent's shell that has a terminal (a pty wrapper, a tmux it started) adds, updates and removes nothing", async () => {
    for (const env of [{ CLAUDECODE: "1" }, { AI_AGENT: "x" }] as Record<string, string>[]) {
      for (const files of [{}, { [FILE]: OLD }, { [FILE]: skillBody() }]) {
        for (const args of [[], ["--remove"]]) {
          const { sys, placed, removed } = fakeSystem({ env, dirs: [".claude"], files, stdinTty: true });
          let asked = false;
          const e = await setupAgent(parse(args, new Set(["dry-run", "remove"])), io(), { sys, me: signedIn, signIn: async () => void (asked = true) }).catch((x) => x);
          expect(e.code, `${JSON.stringify(env)} ${args}`).toBe("setup_needs_terminal");
          expect(e.exit).toBe("refused");
          expect([placed, removed, asked]).toEqual([[], [], false]);
        }
      }
      // A dry run changes nothing, so it still answers there.
      const { sys, placed } = fakeSystem({ env, dirs: [".claude"], stdinTty: true });
      const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys, me: signedIn });
      expect(dry.data).toMatchObject({ target: "claude", skill: { state: "planned" }, dry_run: true });
      expect(placed).toEqual([]);
    }
  });

  for (const [platform, bin, invocation] of [
    ["linux", "/opt/right now/rightnow", "'/opt/right now/rightnow'"],
    ["win32", "C:\\Right Now\\rightnow.exe", "& 'C:\\Right Now\\rightnow.exe'"],
  ] as const) {
    test("a bare command keeps the workspace and asks the person to check the selected copy on " + platform, async () => {
      const { sys, files } = fakeSystem({ platform, dirs: [".claude"], bin: "rightnow" });
      const r = await setupAgent(parse(["--workspace", "sample"]), io(), { sys, me: async () => ({ workspace: "Sample", id: "ws_sample", slug: "sample", can_request: false }) });
      expect(files.get(FILE)).toContain(CLI_PATH);
      expect(r.text!.split("\n").slice(-2)).toEqual([SELECT_COPY, "Next: rightnow check ORG/NAME --gpu KIND --workspace-id ws_sample"]);
      expect(r.next).toBeUndefined();
    });

    test("the next check uses the selected CLI and workspace after refreshing Claude Code on " + platform, async () => {
      const { sys, placed, files } = fakeSystem({ platform, dirs: [".claude"], files: { [FILE]: skillBody(VERSION, "/old/rightnow") }, bin });
      const r = await setupAgent(parse(["--workspace", "sample"]), io(), { sys, me: async () => ({ workspace: "Sample", id: "ws_sample", slug: "sample", can_request: false }) });
      expect(placed).toEqual([FILE]);
      expect(files.get(FILE)).toBe(skillBody(VERSION, bin));
      expect(r.text).toContain("Next: " + invocation + " check ORG/NAME --gpu KIND --workspace-id ws_sample");
      expect(r.text).not.toContain("/old/rightnow");
      expect(r.text).not.toContain(SELECT_COPY);
      expect(r.next).toBeUndefined();
    });
  }

  test("the selected executable remains on one line in the generated skill and next check", async () => {
    const bin = "/opt/new\nfolder/rightnow";
    const { sys, files } = fakeSystem({ dirs: [".claude"], bin });
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(files.get(FILE)).not.toContain(bin);
    expect(r.text).not.toContain(bin);
    expect(r.text).toContain("Use a path without control characters");
    expect(r.text).not.toContain("Next: rightnow check");
  });

  test("in the person's own terminal, with Claude Code here: the skill, the sign-in, the next command on its own line, and the other agents only named", async () => {
    const { sys } = fakeSystem({ dirs: [".claude", ".cursor"] });
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(r.text!.split("\n")).toEqual([
      `${m.done} Installed RightNow skill to ${FILE}`,
      "  workspace    Acme",
      "  sign-in      Signed in. You use the Start page. --request is for withdrawal.",
      "  also found   Cursor (rightnow guide prints their prompt)",
      SELECT_COPY,
      "Next: rightnow check ORG/NAME --gpu KIND --workspace-id ws1",
    ]);
    expect(r.data).toMatchObject({ target: "claude", skill: { state: "added" }, signed_in: true });
  });

  test("each colour means one thing: the skill line done, the next command dim, the missing sign-in the person's step", async () => {
    const tag = (text: string) => paintLines(text, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain");
    const signed = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: signedIn });
    expect(tag(signed.text!)).toEqual(["32", "plain", "plain", "plain", "2"]);
    const not = await setupAgent(parse([]), io({ tty: { out: false, err: false } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(not.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, `${m.wait} Not signed in`, "Next: rightnow login"]);
    expect(tag(not.text!)).toEqual(["32", "33", "2"]);
    expect(not.data).toMatchObject({ skill: { state: "added" }, signed_in: false });
  });

  test("already there, and our own older skill updated with the version it moved from", async () => {
    const already = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: skillBody() } }).sys, me: signedIn });
    expect(already.text!.split("\n")).toEqual([`${m.done} RightNow skill already in ${FILE}`, "  workspace   Acme", "  sign-in     Signed in. You use the Start page. --request is for withdrawal.",
      SELECT_COPY, "Resume with the original run ID, workspace ID and slug.", "  rightnow run --help",
      "Confirm the workspace with RightNow. The ID in a browser link can differ.", "  rightnow whoami --json",
      "Check a new model. This sends its ID and settings to RightNow.", "  rightnow check ORG/NAME --gpu KIND --workspace-id ws1"]);
    const updated = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: OLD } }).sys, me: signedIn });
    expect(updated.text!.split("\n")).toEqual([
      `${m.done} Updated RightNow skill in ${FILE}`,
      `  version     2.4.0 to ${VERSION}`,
      "  workspace   Acme",
      "  sign-in     Signed in. You use the Start page. --request is for withdrawal.",
      SELECT_COPY,
      "Next: rightnow check ORG/NAME --gpu KIND --workspace-id ws1",
    ]);
  });

  test("a dry run says so first, then what a real run would do to the file", async () => {
    const dry = (o: Parameters<typeof fakeSystem>[0], me: SetupDeps["me"] = signedIn) => setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem(o).sys, me });
    expect((await dry({ dirs: [".claude"] })).text!.split("\n")).toEqual([`${m.going} Dry run: nothing was changed`, `  would add   ${FILE}`, "Sign-in was not checked."]);
    expect((await dry({ dirs: [".claude"], files: { [FILE]: OLD } })).text!.split("\n")).toEqual([
      `${m.going} Dry run: nothing was changed`,
      `  would write   ${FILE}`,
      `  version       2.4.0 to ${VERSION}`,
      "Sign-in was not checked.",
    ]);
    expect((await dry({ dirs: [".claude"] }, async () => null)).text!.split("\n")).toEqual([`${m.going} Dry run: nothing was changed`, `  would add   ${FILE}`, "Sign-in was not checked."]);
    expect((await dry({ dirs: [".claude"], files: { [FILE]: "my own notes" } })).text!.split("\n")).toEqual([
      `${m.going} Dry run: nothing was changed`,
      `${m.wait} A skill named rightnow is already there and was left as it is`,
      `  path   ${FILE}`,
      "Sign-in was not checked.",
    ]);
  });

  test("--remove says what it took away, or that there was nothing, or that the person's own skill stays", async () => {
    const remove = (o: Parameters<typeof fakeSystem>[0]) => setupAgent(parse(["--remove"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem(o).sys, me: signedIn });
    expect((await remove({ dirs: [".claude"], files: { [FILE]: skillBody() } })).text).toBe(`${m.done} Removed RightNow skill from ${FILE}`);
    expect((await remove({ dirs: [".claude"] })).text).toBe(`${m.going} No RightNow skill at ${FILE}`);
    expect((await remove({ dirs: [".claude"], files: { [FILE]: "my own notes" } })).text).toBe(`${m.wait} A skill named rightnow is already there and was left as it is\n  path   ${FILE}`);
  });

  test("removal without an installed skill offers no installation or sign-in", async () => {
    for (const fixture of [{}, { onPath: ["codex"] }, { env: { CODEX_SANDBOX: "fixture" } }]) {
      const { sys, placed, removed, swept } = fakeSystem(fixture);
      const denied = async (): Promise<never> => { throw Error("Unexpected sign-in"); };
      const result = await setupAgent(parse(["--remove"], new Set(["remove"])), io(), { sys, me: denied, signIn: denied });
      expect(result.text).toBe(`${m.going} No RightNow skill to remove.`);
      expect(result.data).toMatchObject({ target: null, skill: null, signed_in: null });
      expect(result.next).toBeUndefined();
      expect([placed, removed, swept]).toEqual([[], [], []]);
    }
  });

  test("a refused removal keeps --remove in human and JSON recovery", async () => {
    for (const fixture of [{ platform: "win32", stdinTty: false }, { stdinTty: false }, { env: { AI_AGENT: "fixture" } }]) {
      const { sys, placed, removed, swept } = fakeSystem({ ...fixture, files: { [FILE]: OLD } });
      const error = await setupAgent(parse(["--remove"], new Set(["remove"])), io(), { sys }).catch((e) => e);
      expect(error.code).toBe("setup_needs_terminal");
      expect(error.exit).toBe("refused");
      for (const hint of [error.hint, personHint(error, "setup agent")]) {
        expect(hint).toContain("--remove");
        expect(hint).not.toContain("rightnow setup");
      }
      expect([placed, removed, swept]).toEqual([[], [], []]);
    }
  });

  test("inside Codex's own sandbox it writes nothing, says so, and names the line for Claude Code", async () => {
    const { sys, placed } = fakeSystem({ env: { CODEX_SANDBOX: "seatbelt" }, dirs: [".claude", ".codex"] });
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(placed).toEqual([]);
    expect(r.text!.split("\n")).toEqual([
      `${m.going} Nothing was installed: Codex reads its skills elsewhere`,
      `${m.wait} Paste the prompt from rightnow guide into Codex instead`,
      "For Claude Code: rightnow setup agent --target claude",
      "Next: rightnow setup agent --target codex",
    ]);
    // Keep the Claude Code option and point Codex at its own preview.
    expect(paintLines(r.text!, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain")).toEqual(["plain", "33", "plain", "2"]);
    for (const line of r.text!.split("\n")) expect([...line].length).toBeLessThanOrEqual(80);
    expect(r.data).toEqual({ target: null, skill: null, signed_in: null, found: ["Claude Code", "Codex"] });
  });

  test("when Codex alone is found, suggest its preview and write nothing", async () => {
    const alone: Parameters<typeof fakeSystem>[0][] = [{ onPath: ["codex"] }, { dirs: [".codex"] }, { env: { CODEX_SANDBOX_NETWORK_DISABLED: "1" } }, { env: { CODEX_THREAD_ID: "0199-ab" } }];
    for (const fixture of alone) {
      const { sys, placed, removed, swept } = fakeSystem(fixture);
      const denied = async (): Promise<never> => { throw Error("Unexpected sign-in"); };
      const result = await setupAgent(parse([]), io(), { sys, me: denied, signIn: denied });
      expect(result.text).toContain("Next: rightnow setup agent --target codex");
      expect(result.next).toBeUndefined();
      expect([placed, removed, swept]).toEqual([[], [], []]);
    }
  });

  test("typed in VS Code's or Cursor's terminal with Claude Code on the machine: the skill goes where Claude Code reads it", async () => {
    // An editor's terminal is where a person types, whatever agent they use: TERM_PROGRAM and CURSOR_TRACE_ID name no agent.
    for (const env of [{ TERM_PROGRAM: "vscode" }, { CURSOR_TRACE_ID: "x" }] as Record<string, string>[]) {
      const { sys, files } = fakeSystem({ env, dirs: [".claude", ".cursor"], onPath: ["code"] });
      const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
      expect(r.data, JSON.stringify(env)).toMatchObject({ target: "claude", skill: { state: "added", path: FILE } });
      expect(files.get(FILE)).toBe(skillBody());
      expect(r.text!.split("\n")[0]).toBe(`${m.done} Installed RightNow skill to ${FILE}`);
      // --remove there takes it away again, and a dry run reads it.
      const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys, me: signedIn });
      expect(dry.data).toMatchObject({ target: "claude", skill: { state: "already" } });
      const gone = await setupAgent(parse(["--remove"], new Set(["dry-run", "remove"])), io(), { sys, me: signedIn });
      expect(gone.data).toMatchObject({ target: "claude", skill: { state: "removed" } });
      expect(files.has(FILE)).toBe(false);
    }
  });

  test("--remove and --dry-run find the skill by its path even where nothing names Claude Code", async () => {
    // Codex's sandbox with our skill in place: --remove takes it away, --dry-run reads it.
    const here = fakeSystem({ env: { CODEX_SANDBOX: "seatbelt" }, files: { [FILE]: skillBody() } });
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: here.sys, me: signedIn });
    expect(dry.data).toMatchObject({ target: "claude", skill: { state: "already", path: FILE } });
    const gone = await setupAgent(parse(["--remove"], new Set(["dry-run", "remove"])), io(), { sys: here.sys, me: signedIn });
    expect(gone.data).toMatchObject({ target: "claude", skill: { state: "removed" } });
    expect(here.removed).toEqual([FILE]);
  });

  test("a write in a terminal that carries any agent's mark is refused, and nothing changes", async () => {
    for (const env of [{ CLAUDECODE: "1" }, { AI_AGENT: "x" }, { CURSOR_AGENT: "1" }, { CODEX_THREAD_ID: "0199-ab" }] as Record<string, string>[]) {
      const { sys, placed } = fakeSystem({ env, dirs: [".claude"] });
      await expect(setupAgent(parse(["--target", "claude"], new Set()), io(), { sys, me: signedIn })).rejects.toMatchObject({ code: "setup_needs_terminal" });
      expect(placed).toEqual([]);
    }
  });

  test("no skill to set up here: nothing was installed on a plain line, the person's step yellow, the line for Claude Code, each within 80 columns", async () => {
    const tag = (text: string) => paintLines(text, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain");
    const bare = await setupAgent(parse([]), io(), { sys: fakeSystem({ env: { TERM_PROGRAM: "vscode" }, onPath: ["code"] }).sys, me: signedIn });
    expect(bare.text!.split("\n")).toEqual([
      `${m.going} Nothing was installed: no Claude Code on this machine`,
      `${m.wait} Paste the prompt from rightnow guide into your coding agent instead`,
      "For Claude Code: rightnow setup agent --target claude",
      "Next: rightnow guide",
    ]);
    expect(tag(bare.text!)).toEqual(["plain", "33", "plain", "2"]);
    for (const line of bare.text!.split("\n")) expect([...line].length).toBeLessThanOrEqual(80);
    // The JSON: no target, no skill, the agents found.
    expect(bare.data).toEqual({ target: null, skill: null, signed_in: null, found: ["VS Code"] });
  });

  test("Cursor, VS Code and Codex all found: every line but the path's stays within 80 columns, in every state", async () => {
    // The person's own terminal: Claude Code is found by its folder, never by a coding agent's shell.
    const all = { dirs: [".claude", ".cursor", ".codex"], onPath: ["code"] };
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem({ ...all, files: { [FILE]: OLD } }).sys, me: signedIn });
    expect(dry.text!.split("\n")).toEqual([
      `${m.going} Dry run: nothing was changed`,
      `  would write   ${FILE}`,
      `  version       2.4.0 to ${VERSION}`,
      "  also found    Cursor, VS Code, Codex (rightnow guide prints their prompt)",
      "Sign-in was not checked.",
    ]);
    for (const files of [{}, { [FILE]: skillBody() }, { [FILE]: OLD }, { [FILE]: "my own notes" }]) {
      for (const args of [[], ["--dry-run"], ["--remove"]]) {
        for (const me of [signedIn, async () => null]) {
          const r = await setupAgent(parse(args, new Set(["dry-run", "remove"])), io({ tty: { out: false, err: false } }), { sys: fakeSystem({ ...all, files }).sys, me });
          for (const line of r.text!.split("\n").filter((l) => !l.includes(FILE))) {
            if (line.includes("rightnow check ORG/NAME")) expect(line).toEndWith("--workspace-id ws1");
            else expect([...line].length).toBeLessThanOrEqual(80);
          }
        }
      }
    }
  });

  test("a sign-in whose workspace has no name still shows, as ?, the way whoami shows it", async () => {
    const r = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => ({ workspace: "", slug: null, can_request: true }) });
    expect(r.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, "  workspace   ?", "  sign-in     Signed in. You use the Start page. --request is for withdrawal.", SELECT_COPY, "Confirm the workspace ID and slug before checking a model.", "Next: rightnow whoami --json"]);
    // The JSON keeps the name as it read it.
    expect(r.data).toMatchObject({ signed_in: true, workspace: "" });
  });

  test("our own skill at this same version, edited by hand: kept as it is, in a real run, a dry run and --remove", async () => {
    const edited = skillBody() + "\nmy own line\n";
    const one = fakeSystem({ dirs: [".claude"], files: { [FILE]: edited } });
    const real = await setupAgent(parse([]), io(), { sys: one.sys, me: signedIn });
    expect(real.text!.split("\n")).toEqual([
      `${m.wait} The RightNow skill was edited here and was left as it is`,
      `  path         ${FILE}`,
      "  to replace   rightnow setup agent --force",
      "  workspace    Acme",
      "  sign-in      Signed in. You use the Start page. --request is for withdrawal.",
    ]);
    expect(real.data).toMatchObject({ skill: { state: "kept_changed", from: VERSION } });
    expect(one.files.get(FILE)).toBe(edited);
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: edited } }).sys, me: signedIn });
    expect(dry.data).toMatchObject({ skill: { state: "kept_changed" } });
    const two = fakeSystem({ dirs: [".claude"], files: { [FILE]: edited } });
    const gone = await setupAgent(parse(["--remove"], new Set(["dry-run", "remove"])), io(), { sys: two.sys, me: signedIn });
    expect(gone.data).toMatchObject({ skill: { state: "kept_changed" } });
    expect(two.removed).toEqual([]);
  });


  test("not signed in, in a terminal: it signs in (with the workspace when given), then checks with one real call", async () => {
    const { sys } = fakeSystem({ dirs: [".claude"] });
    let asked: string | null | undefined;
    let done = false;
    const r = await setupAgent(parse(["--workspace", "acme"]), io(), { sys, me: async () => (done ? { workspace: "Acme", id: "workspace_1", slug: "acme", can_request: true } : null), signIn: async (_io, ws) => { asked = ws; done = true; } });
    expect(asked).toBe("acme");
    expect(r.data).toMatchObject({ signed_in: true, workspace: "Acme", other_workspace: false });
    expect(r.data).toMatchObject({ sign_in_reused: false, kit_only: false });
    expect(r.text!.split("\n").at(-1)).toBe("Next: rightnow check ORG/NAME --gpu KIND --workspace-id workspace_1");
  });

  test("under --json, or in a dry run, it never starts a sign-in; a dry run writes nothing", async () => {
    for (const [args, o] of [[[], { json: true }], [["--dry-run"], {}]] as const) {
      const { sys, placed } = fakeSystem({ dirs: [".claude"] });
      let asked = false;
      const r = await setupAgent(parse([...args], new Set(["dry-run", "remove"])), io(o), { sys, me: async () => null, signIn: async () => void (asked = true) });
      expect(asked).toBe(false);
      expect(r.data).toMatchObject({ signed_in: args.length ? null : false });
      if (args.length) expect(placed).toEqual([]);
    }
  });

  test("signed out under --json: next names the login an agent runs, with the workspace when given; no human block", async () => {
    const json = io({ json: true, tty: { out: false, err: false } });
    const plain = await setupAgent(parse([]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(plain.next?.map((n) => n.argv)).toEqual([["rightnow", "login", "--json"]]);
    expect(plain.human).toBeUndefined();
    expect(plain.data).toMatchObject({ signed_in: false, other_workspace: false });
    const pinned = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(pinned.next?.map((n) => n.argv)).toEqual([["rightnow", "login", "--workspace", "acme", "--json"]]);
    expect(pinned.next?.[0]?.arguments).toEqual({ workspace: "acme" });
    // A dry run signs nothing in, so it names no step; signed in, the next step is the person's line only.
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(dry.next).toBeUndefined();
    expect((await setupAgent(parse([]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: signedIn })).next).toBeUndefined();
  });

  test("another workspace during setup needs a separate human choice and no runnable sign-in", async () => {
    const elsewhere = async () => ({ workspace: "Other Co", id: "workspace_2", slug: "other", can_request: true });
    const r = await setupAgent(parse(["--workspace", "acme"]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: elsewhere });
    expect(r.text!.split("\n")).toEqual([
      `${m.done} Installed RightNow skill to ${FILE}`,
      "  workspace   Other Co",
      "  sign-in     Signed in. You use the Start page. --request is for withdrawal.",
      `${m.wait} Signed in to Other Co, not acme`,
      "Keep your current sign-in. Confirm the workspace before continuing.",
      "Run this only if you choose to replace the saved sign-in.",
      "rightnow login --new --workspace acme",
    ]);
    const tag = (text: string) => paintLines(text, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain");
    expect(tag(r.text!).slice(0, 4)).toEqual(["32", "plain", "plain", "33"]);
    expect(r.data).toMatchObject({ signed_in: true, workspace: "Other Co", other_workspace: true });
    expect(r.exit).toBeUndefined();
    expect(r.next).toBeUndefined();
    // A missing slug does not establish a match. Only offer a check for a known match.
    for (const slug of [null, "acme"]) {
      const same = await setupAgent(parse(["--workspace", "acme"]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => ({ workspace: "Acme", id: "workspace_1", slug, can_request: true }) });
      expect(same.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, "  workspace   Acme", "  sign-in     Signed in. You use the Start page. --request is for withdrawal.",
        ...(slug === null ? [`${m.wait} Could not confirm workspace acme. Check rightnow whoami --json.`]
          : [SELECT_COPY, "Next: rightnow check ORG/NAME --gpu KIND --workspace-id workspace_1"])]);
      expect(same.data).toMatchObject({ other_workspace: false });
      expect(same.next).toBeUndefined();
    }
    // Without --workspace another workspace is no mismatch.
    const unpinned = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: elsewhere });
    expect(unpinned.data).toMatchObject({ other_workspace: false });
    expect(unpinned.text!.split("\n").at(-1)).toBe("Next: rightnow check ORG/NAME --gpu KIND --workspace-id workspace_2");
  });

  test("the identity read names another workspace and leaves saved and fixed access untouched", async () => {
    const api = fakeApi();
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    const keys = ["RIGHTNOW_API_URL", "RIGHTNOW_TOKEN", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN"] as const;
    const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    api.tokens.add(TOKEN);
    api.meSlug = "other";
    Object.assign(process.env, { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off" });
    delete process.env.RIGHTNOW_TOKEN;
    const json = io({ json: true, tty: { out: false, err: false } });
    try {
      // The current sign-in stays in place until the person explicitly changes it.
      await store.write({ api: api.url, access_token: TOKEN, refresh_token: "rt_" + "r".repeat(30), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test Workspace" } });
      const saved = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys });
      expect(saved.data).toMatchObject({ signed_in: true, workspace: "Test Workspace", other_workspace: true });
      expect(saved.next).toBeUndefined();
      expect(saved.text).toContain("only if you choose to replace the saved sign-in");
      expect(saved.text!.split("\n").at(-1)).toBe("rightnow login --new --workspace acme");
      process.env.RIGHTNOW_TOKEN = TOKEN;
      const fixed = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys });
      expect(fixed.data).toMatchObject({ signed_in: true, workspace: "Test Workspace", other_workspace: true });
      expect(fixed.text).toContain("Signed in with RIGHTNOW_TOKEN. You use the Start page. --request is for withdrawal.");
      expect(fixed.text).toContain(`${m.wait} Signed in to Test Workspace, not acme`);
      expect(fixed.text).toContain("use a separate terminal without RIGHTNOW_TOKEN");
      expect(fixed.next).toBeUndefined();
      const shells: Record<string, string>[] = [{}, { MSYSTEM: "MINGW64" }];
      for (const env of shells) {
        const windows = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"], platform: "win32", env }).sys });
        expect(windows.next).toBeUndefined();
        expect(windows.text).toContain("use a separate terminal without RIGHTNOW_TOKEN");
        expect(windows.text).not.toMatch(/unset |Remove-Item |set RIGHTNOW_TOKEN=|Next:/);
      }
    } finally {
      for (const k of keys) {
        if (was[k] === undefined) delete process.env[k];
        else process.env[k] = was[k];
      }
      api.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  test("--workspace takes only a slug's shape, refused before anything changes, as login refuses it", async () => {
    for (const given of ["Acme", "Acme Corp", "-acme"]) {
      const { sys, placed } = fakeSystem({ dirs: [".claude"] });
      let read = 0;
      let started = 0;
      const deps: SetupDeps = {
        sys,
        me: async () => {
          read++;
          return { workspace: "Acme", slug: "acme", can_request: true };
        },
        signIn: async () => {
          started++;
        },
      };
      const e = await setupAgent(parse(["--workspace", given]), io(), deps).catch((x) => x);
      expect(e.code).toBe("usage");
      expect(e.message).toBe("--workspace takes the workspace's slug: rightnow whoami --json shows it (data.workspace.slug).");
      expect([placed, read, started]).toEqual([[], 0, 0]);
    }
  });

  test("a rejected setup target never suggests dropping it or choosing another host", async () => {
    for (const args of [["--target", "cursor"], ["--target", "codxe", "--dry-run"]]) {
      const { sys, placed, removed, swept } = fakeSystem({ env: { CLAUDECODE: "1" } });
      let reads = 0, starts = 0;
      const deps: SetupDeps = {
        sys,
        me: async () => { reads++; return null; },
        signIn: async () => { starts++; },
      };
      const e = await setupAgent(parse(args), io(), deps).catch((x) => x);
      expect(e.code).toBe("usage");
      expect(e.next).toBeUndefined();
      for (const text of [e.hint, personHint(e, "setup agent")]) {
        expect(text).toContain("--target");
        expect(text).not.toMatch(/leave it out|codxe|cursor/i);
      }
      expect([placed, removed, swept, reads, starts]).toEqual([[], [], [], 0, 0]);
    }
  });
});

describe("the sign-in it starts shows the person where to approve it", () => {
  const LINK = "https://www.rightnowai.co/dashboard/cli/device";

  test("a login that did not finish is shown as login shows it: its text, its human block with the code, its tail", () => {
    const device: Result = {
      command: "login",
      data: { state: "pending", method: "device", user_code: "BCDF-GHJK" },
      text: "Not approved yet. This is not a failure: the next login picks up the same code.",
      human: { action: "approve_terminal", link: LINK, code: "BCDF-GHJK", say: "x", wait_command: "rightnow login --wait 90 --request --json" },
      tail: ["Only the workspace owner can approve."],
    };
    expect(signInLines(device)).toEqual([
      "Not approved yet. This is not a failure: the next login picks up the same code.",
      ...humanLines(device.human!),
      "Only the workspace owner can approve.",
    ]);
    expect(signInLines(device).join("\n")).toMatch(/^ {2}Code +BCDF-GHJK$/m);
    // A page already open in the browser: the block names the page, with no code to type.
    const browser: Result = { command: "login", data: { state: "pending", method: "browser" }, human: { action: "approve_terminal", link: LINK, say: "x", wait_command: "rightnow login --wait 50 --request --json" } };
    expect(signInLines(browser)).toEqual(humanLines(browser.human!));
    expect(signInLines(browser).join("\n")).toMatch(new RegExp(`^ {2}Link +${LINK.replace(/[.]/g, "\\.")}$`, "m"));
    // A block that already sits in the text (a person's login with no wait) shows once, as it is.
    expect(signInLines({ command: "login", data: { state: "pending" }, text: `  Code   BCDF-GHJK\nThen run: rightnow login --wait 90 --request` })).toEqual([`  Code   BCDF-GHJK\nThen run: rightnow login --wait 90 --request`]);
    // A finished sign-in shows nothing here: setup's own rows say where it is signed in.
    expect(signInLines({ command: "login", data: { state: "signed_in", already: false }, text: "Signed in to Acme." })).toEqual([]);
  });

  test("even with piped input the real login shows the code on stderr and waits in setup", async () => {
    const api = fakeApi();
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    const keys = ["RIGHTNOW_API_URL", "RIGHTNOW_TOKEN", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN", "RIGHTNOW_NO_BROWSER"] as const;
    const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.assign(process.env, { RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: "", RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1" });
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
    const err: string[] = [];
    try {
      const stop = new AbortController();
      const r = await setupAgent(parse([]), io({ signal: stop.signal, err(s) {
        err.push(s);
        if (s.includes("BCDF-GHJK")) stop.abort();
      }, tty: { out: true, err: false } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
      const shown = err.join("\n");
      expect(shown).toContain("BCDF-GHJK");
      expect(shown).toContain(`${api.url}/device`);
      // The login's own next step, which only its Result carries.
      expect(shown).toContain("Then run: rightnow login --device --wait 90");
      expect(shown).not.toContain("--request");
      expect(api.deviceScopes).toEqual(["optimizations"]);
      expect(r.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, `${m.wait} Not signed in`, "Next: rightnow login --device --wait 90"]);
      expect(r.next).toMatchObject([{ tool: "rightnow_login", arguments: { device: true, wait: 50 } }]);
      expect(r.data).toMatchObject({ signed_in: false });
    } finally {
      if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
      else delete (process.stdin as { isTTY?: boolean }).isTTY;
      for (const k of keys) {
        if (was[k] === undefined) delete process.env[k];
        else process.env[k] = was[k];
      }
      api.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("the skill is reported even when the sign-in is not read", () => {
  const down = async (): Promise<never> => {
    throw new CliError("network", "Could not reach RightNow.", "network", "Check this machine can open https://www.rightnowai.co, then run the command again.");
  };

  test("RightNow out of reach: the skill line first, then the sign-in not read and its own step, exit by the sign-in's code", async () => {
    const { sys, files } = fakeSystem({ dirs: [".claude"] });
    const r = await setupAgent(parse([]), io(), { sys, me: down });
    expect(files.get(FILE)).toBe(skillBody());
    expect(r.text!.split("\n")).toEqual([
      `${m.done} Installed RightNow skill to ${FILE}`,
      `${m.wait} Sign-in not read: Could not reach RightNow.`,
      // The hint as an error prints it in a terminal (emitError): two spaces in, wrapped within 80 columns.
      "  Check this machine can open https://www.rightnowai.co,",
      "  then run the command again.",
    ]);
    expect(r.data).toMatchObject({ skill: { state: "added" }, signed_in: null, sign_in_error: "network" });
    expect(r.exit).toBe("network");
    // A dry run offline still says what it would do.
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: down });
    expect(dry.text!.split("\n")).toEqual([`${m.going} Dry run: nothing was changed`, `  would add   ${FILE}`, "Sign-in was not checked."]);
    expect(dry.data).toMatchObject({ skill: { state: "planned" }, signed_in: null, sign_in_error: null });
  });

  test("RightNow busy, or asking this machine to wait: under the skill's line nothing says nothing was done, and the wait stays", async () => {
    // As the API client throws them: a 503 that named no wait (busy), and a 429 that named one.
    const answers = [
      new CliError("server", "RightNow is busy.", "network", "Nothing was done. Wait a minute, then run the same command again."),
      new CliError("rate_limited", "Too many requests. RightNow asked this machine to wait.", "network", "Nothing was done. Wait 30 s, then run the same command again.", { data: { retry_after_s: 30 } }),
    ];
    for (const e of answers) {
      const { sys, files } = fakeSystem({ dirs: [".claude"] });
      const r = await setupAgent(parse([]), io(), { sys, me: async () => { throw e; } });
      expect(files.get(FILE)).toBe(skillBody());
      const lines = r.text!.split("\n");
      expect(lines[0]).toBe(`${m.done} Installed RightNow skill to ${FILE}`);
      const after = lines.slice(1).join("\n");
      expect(after, e.code).not.toContain("Nothing was");
      expect(after.replace(/\n +/g, " "), e.code).toContain(`Wait ${e.code === "server" ? "a minute" : "30 s"}, then run the same command again.`);
      expect(r.data).toMatchObject({ skill: { state: "added" }, signed_in: null, sign_in_error: e.code });
      expect(r.exit).toBe("network");
    }
    // A sign-in setup started that failed the same way: its own words stay, without the call's nothing-was sentence.
    const signIn = async () => {
      throw Object.assign(new CliError("server", "RightNow is busy.", "network", "Nothing was sent. Wait a minute, then run the same command again."), { person: "Nothing was changed. Wait a minute, then run rightnow setup again." });
    };
    const r = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null, signIn });
    expect(r.text!.split("\n").slice(1)).toEqual([`${m.wait} Not signed in: RightNow is busy.`, "  Wait a minute, then run rightnow setup again."]);
  });

  test("a sign-in read that hangs gets one short try, never a minute of nothing", async () => {
    const hang = () => new Promise<never>(() => {});
    const began = Date.now();
    const r = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: hang, readCapMs: 50 });
    expect(Date.now() - began).toBeLessThan(5_000);
    expect(r.data).toMatchObject({ skill: { state: "added" }, signed_in: null, sign_in_error: "network" });
    // RightNow may have answered (a 429 the client waits out): the line says the read did not finish, never that it was silent.
    expect(r.text!.split("\n")[1]).toBe(`${m.wait} Sign-in not read: The read did not finish within 1 s.`);
  });

  test("in a terminal, a slow read says on stderr that the skill is in place and the sign-in is still being read; --json says nothing there", async () => {
    const slow = () => new Promise<null>((ok) => setTimeout(() => ok(null), 150));
    const err: string[] = [];
    await setupAgent(parse([]), io({ err: (s) => void err.push(s), tty: { out: false, err: true } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: slow, noteAfterMs: 10 });
    expect(err.join("\n")).toContain("Skill in place. Still reading this machine's sign-in from RightNow...");
    const quiet: string[] = [];
    await setupAgent(parse([]), io({ json: true, err: (s) => void quiet.push(s), tty: { out: false, err: true } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: slow, noteAfterMs: 10 });
    expect(quiet).toEqual([]);
    // A fast read prints nothing more.
    const fast: string[] = [];
    await setupAgent(parse([]), io({ err: (s) => void fast.push(s) }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: signedIn, noteAfterMs: 10 });
    expect(fast).toEqual([]);
  });

  test("a sign-in turned down in the browser: the skill still reported, then not signed in with the reason, exit by its code", async () => {
    const turnedDown = async () => {
      throw new CliError("access_denied", "The sign-in was turned down in the browser.", "auth", "Ask the person before you start again with rightnow login --json.");
    };
    const r = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null, signIn: turnedDown });
    expect(r.text!.split("\n")).toEqual([
      `${m.done} Installed RightNow skill to ${FILE}`,
      `${m.wait} Not signed in: The sign-in was turned down in the browser.`,
      "  If you want to try again, start a new sign-in in the same workspace.",
    ]);
    expect(r.data).toMatchObject({ skill: { state: "added" }, signed_in: null, sign_in_error: "access_denied" });
    expect(r.exit).toBe("auth");
  });

  test("only an unfinished sign-in keeps the returned wait after setup rechecks the workspace", async () => {
    const pending = nextStep(["login"], null, { device: true, wait: 90, workspace: "sample" });
    for (const state of ["pending", "approved", "error"]) {
      let reads = 0;
      const result = await setupAgent(parse(["--workspace", "sample"]), io(), {
        sys: fakeSystem({ dirs: [".claude"] }).sys,
        me: async () => {
          if (++reads === 1 || state === "pending") return null;
          if (state === "error") throw new CliError("network", "Read failed.", "network");
          return { id: "ws_test01", workspace: "Sample", slug: "sample", can_request: false };
        },
        signIn: async () => ({ pending }),
      });
      expect(reads).toBe(2);
      if (state === "pending") {
        expect(result.text).toEndWith("Next: rightnow login --device --wait 90 --workspace sample");
        expect(result.next).toEqual([pending]);
      } else {
        expect(result.text).not.toContain("login --device");
        expect(result.next).toBeUndefined();
        expect(result.data).toMatchObject({ signed_in: state === "approved" ? true : null });
      }
    }
  });

  test("a sign-in stopped with Ctrl-C: the skill still reported, not signed in, the login line, exit 130", async () => {
    let reads = 0;
    const r = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => (reads++, null), signIn: async () => ({ stopped: true }) });
    expect(r.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, `${m.wait} Not signed in: the sign-in was stopped`, "Next: rightnow login"]);
    expect(r.exit).toBe("stopped");
    expect(reads).toBe(1);
  });

  test("the real sign-in's wait ends at the first Ctrl-C with the code still pending; a second press ends the CLI", async () => {
    const api = fakeApi();
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    const keys = ["RIGHTNOW_API_URL", "RIGHTNOW_TOKEN", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN", "RIGHTNOW_NO_BROWSER"] as const;
    const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.assign(process.env, { RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: "", RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1" });
    Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
    let press: (() => void) | null = null;
    const exits: number[] = [];
    const sig = { on: (_s: "SIGINT", f: () => void) => void (press = f), off: () => void (press = null), exit: (code: number) => void exits.push(code) };
    try {
      const began = Date.now();
      let afterFirst: number[] = [];
      // Two presses before the wait has ended: the first ends the wait, the second ends the CLI with 130.
      setTimeout(() => {
        press?.();
        afterFirst = [...exits];
        press?.();
      }, 300);
      const r = await signInHere(io({ err: () => {}, tty: { out: true, err: false } }), null, sig);
      expect(r.stopped).toBe(true);
      expect(Date.now() - began).toBeLessThan(10_000);
      expect(afterFirst).toEqual([]);
      expect(exits).toEqual([130]);
      // The handler is gone once the sign-in returns: the process keeps its default Ctrl-C.
      expect(press).toBeNull();
      // The code stays pending: the next login picks it up, and the person's Authorize still counts.
      expect(pendingHere(api.url, process.env, Date.now(), PLAIN_SCOPE)).not.toBeNull();
      expect(pendingHere(api.url, process.env, Date.now(), REQUEST_SCOPE)).toBeNull();
    } finally {
      if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
      else delete (process.stdin as { isTTY?: boolean }).isTTY;
      for (const k of keys) {
        if (was[k] === undefined) delete process.env[k];
        else process.env[k] = was[k];
      }
      api.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("where the skill goes", () => {
  test("CLAUDE_CONFIG_DIR, as a full path, is where Claude Code reads its skills: the skill goes there and is found and removed there", async () => {
    const ALT = "/srv/alt-claude";
    const ALT_FILE = join(ALT, "skills", "rightnow", "SKILL.md");
    const { sys, files } = fakeSystem({ env: { CLAUDE_CONFIG_DIR: ALT }, folders: [ALT] });
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(r.data).toMatchObject({ target: "claude", skill: { state: "added", path: ALT_FILE } });
    expect(files.get(ALT_FILE)).toBe(skillBody());
    expect(files.has(FILE)).toBe(false);
    expect(r.text!.split("\n")[0]).toBe(`${m.done} Installed RightNow skill to ${ALT_FILE}`);
    const gone = await setupAgent(parse(["--remove"], new Set(["dry-run", "remove"])), io(), { sys, me: signedIn });
    expect(gone.data).toMatchObject({ skill: { state: "removed", path: ALT_FILE } });
    // A relative one is not a folder Claude Code names: the home's .claude stays the place.
    const rel = fakeSystem({ env: { CLAUDE_CONFIG_DIR: "claude-alt" }, dirs: [".claude"] });
    expect((await setupAgent(parse([]), io(), { sys: rel.sys, me: signedIn })).data).toMatchObject({ skill: { path: FILE } });
  });

  test("--project puts the skill in the project's .claude, naming no path of this machine, and refuses a folder that is not there", async () => {
    const PROJ = resolve("/srv/proj");
    const PROJ_FILE = join(PROJ, ".claude", "skills", "rightnow", "SKILL.md");
    for (const args of [["--project"], ["--project", "/srv/proj"]]) {
      const { sys, files } = fakeSystem({ folders: [PROJ], bin: "/home/user/.local/bin/rightnow" });
      const r = await setupAgent(parse(args, new Set(["dry-run", "remove", "force"])), io(), { sys, me: signedIn });
      expect(r.data, args.join(" ")).toMatchObject({ target: "claude", skill: { state: "added", path: PROJ_FILE } });
      // A teammate selects the copy on their own machine.
      expect(files.get(PROJ_FILE)).toContain(CLI_PATH);
      expect(files.get(PROJ_FILE)).toBe(skillBody(VERSION, "rightnow"));
      expect(files.has(FILE)).toBe(false);
    }
    const { sys, placed } = fakeSystem({});
    const e = await setupAgent(parse(["--project", "/srv/nowhere"]), io(), { sys, me: signedIn }).catch((x) => x);
    expect(e.code).toBe("not_found");
    expect(e.message).not.toContain("nowhere");
    expect(placed).toEqual([]);
  });

  test("the home folder is read only when setup runs, and one that is empty or not a full path is refused with a code", () => {
    const thrower = () => {
      throw errno("ENOENT", "uv_os_homedir");
    };
    for (const [env, platform, fallback] of [
      [{ USERPROFILE: "" }, "win32", thrower],
      [{ USERPROFILE: "relhome" }, "win32", () => "relhome"],
      [{ HOME: "relhome" }, "linux", () => "relhome"],
      [{ HOME: "" }, "linux", thrower],
    ] as const) {
      const e = (() => {
        try {
          return setupHome(env, platform, fallback);
        } catch (x) {
          return x as CliError;
        }
      })() as CliError;
      expect(e.code, JSON.stringify(env)).toBe("home_unread");
      expect(e.exit).toBe("machine");
      expect(e.message).not.toContain("relhome");
    }
    expect(setupHome({ USERPROFILE: "C:\\Users\\alice" }, "win32", thrower)).toBe("C:\\Users\\alice");
    expect(setupHome({ HOME: "/home/alice" }, "linux", thrower)).toBe("/home/alice");
  });

  test("an empty USERPROFILE and HOME: --version still answers, and setup refuses with a code, never a crash", () => {
    const MAIN = join(import.meta.dir, "../src/main.ts");
    // Bun itself keeps its transpiler cache under the home: with none, it would write it where the process stands. The
    // spawned CLI stands in a folder of its own, with that cache off.
    const cwd = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    const env: Record<string, string | undefined> = { ...process.env, USERPROFILE: "", HOME: "", RIGHTNOW_API_URL: "http://127.0.0.1:9", RIGHTNOW_KEYCHAIN: "off", BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" };
    delete env.CLAUDECODE;
    delete env.AI_AGENT;
    try {
      const version = Bun.spawnSync(["bun", MAIN, "--version"], { cwd, env, stdout: "pipe", stderr: "pipe" });
      expect(version.exitCode).toBe(0);
      expect(version.stdout.toString().trim()).toBe(`rightnow ${VERSION}`);
      expect(version.stderr.toString()).toBe("");
      if (process.platform === "win32") {
        const setup = Bun.spawnSync(["bun", MAIN, "setup", "agent", "--dry-run", "--json"], { cwd, env, stdout: "pipe", stderr: "pipe" });
        expect(setup.exitCode).toBe(8);
        expect(JSON.parse(setup.stdout.toString()).error.code).toBe("home_unread");
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("what stands in the skill's way", () => {
  test("a file where the skill's folder goes, or a folder where its file goes: setup's own words and the path, in a real run and a dry run", async () => {
    const cases: [Parameters<typeof fakeSystem>[0], string, string][] = [
      [{ files: { [DIR]: "x" } }, "not_a_folder", DIR],
      [{ files: { [join(HOME, ".claude", "skills")]: "x" } }, "not_a_folder", join(HOME, ".claude", "skills")],
      [{ folders: [FILE] }, "not_a_file", FILE],
    ];
    for (const [o, reason, at] of cases) {
      for (const args of [[], ["--dry-run"]]) {
        const { sys, placed } = fakeSystem({ dirs: [".claude"], ...o });
        const e = await setupAgent(parse(args, new Set(["dry-run", "remove"])), io(), { sys, me: signedIn }).catch((x) => x);
        expect(e.code, `${reason} ${args}`).toBe("skill_blocked");
        expect(e.exit).toBe("machine");
        expect(e.data).toEqual({ reason });
        expect(e.message).toBe(reason === "not_a_folder" ? `${at} is a file, not a folder.` : `${at} is a folder, not a file.`);
        expect(placed).toEqual([]);
      }
    }
  });

  test("a skill this user cannot write: the path and setup's own step, never the kit's --dir hint; a dry run says the same", async () => {
    for (const args of [[], ["--dry-run"]]) {
      const { sys } = fakeSystem({ dirs: [".claude"], files: { [FILE]: OLD }, unwritable: [FILE] });
      const e = await setupAgent(parse(args, new Set(["dry-run", "remove"])), io(), { sys, me: signedIn }).catch((x) => x);
      expect(e.code).toBe("skill_blocked");
      expect(e.data).toEqual({ reason: "not_writable" });
      expect(e.message).toBe(`This user cannot write to ${FILE}.`);
      expect(e.hint).not.toContain("--dir");
    }
    // A write the file system refuses at the rename (a program holding the file open): the same answer.
    for (const code of ["EPERM", "EBUSY", "EACCES"]) {
      const { sys } = fakeSystem({ dirs: [".claude"], placeError: code });
      const e = await setupAgent(parse([]), io(), { sys, me: signedIn }).catch((x) => x);
      expect(e.code, code).toBe("skill_blocked");
      expect(e.data).toEqual({ reason: "not_writable" });
    }
  });

  test("an empty, zero-filled or cut copy of our skill is ours: replaced, and removed by --remove", () => {
    const body = skillBody();
    const mark = body.indexOf("<!-- written by rightnow setup agent");
    // A cut inside the stamp line, and one near the end: each carries our mark.
    for (const damaged of ["", "\0".repeat(4096), body.slice(0, mark + 50), body.slice(0, body.length - 10)]) {
      const add = fakeSystem({ files: { [FILE]: damaged } });
      expect(placeSkill(add.sys, "add").state).toBe("updated");
      expect(add.files.get(FILE)).toBe(body);
      const gone = fakeSystem({ files: { [FILE]: damaged } });
      expect(placeSkill(gone.sys, "remove").state).toBe("removed");
    }
    // A file of the person's own stays theirs: notes, and a start of a skill named rightnow that never reached our mark.
    for (const theirs of ["my own notes", "---\nname: rightnow\n", body.slice(0, mark)]) {
      for (const mode of ["add", "plan", "remove"] as const) {
        const { sys, placed, removed } = fakeSystem({ files: { [FILE]: theirs } });
        expect(placeSkill(sys, mode).state, `${mode} ${JSON.stringify(theirs.slice(0, 20))}`).toBe("kept_theirs");
        expect([...placed, ...removed]).toEqual([]);
      }
    }
  });

  test("a rename the file system refuses for a moment is tried again, and a same body put there meanwhile is ours", () => {
    const BODY = "body";
    let tries = 0;
    const flaky = () => {
      if (++tries < 3) throw errno("EBUSY");
    };
    renameInto("tmp", "target", BODY, { rename: flaky, read: () => null, sleep: () => {} });
    expect(tries).toBe(3);
    // Another setup put the same skill there: done.
    renameInto("tmp", "target", BODY, { rename: () => { throw errno("EPERM"); }, read: () => BODY, sleep: () => {} });
    // Held for good: the error goes on.
    expect(() => renameInto("tmp", "target", BODY, { rename: () => { throw errno("EPERM"); }, read: () => "other", sleep: () => {} })).toThrow("EPERM");
    // Any other error is not waited on.
    let once = 0;
    expect(() => renameInto("tmp", "target", BODY, { rename: () => { once++; throw errno("ENOSPC"); }, read: () => null, sleep: () => {} })).toThrow("ENOSPC");
    expect(once).toBe(1);
  });

  test("on disk: a temp file a killed setup left is swept, so --remove leaves no folder; a folder in the file's place is named", () => {
    const home = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    try {
      const sys: SetupSystem = { ...REAL_SETUP, home, env: {}, bin: "rightnow", platform: process.platform };
      const dir = join(home, ".claude", "skills", "rightnow");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "SKILL.md"), skillBody());
      // A pid no process holds: that setup was killed between its write and its rename.
      writeFileSync(join(dir, ".SKILL.md.999999.tmp"), "half");
      expect(placeSkill(sys, "remove").state).toBe("removed");
      expect(existsSync(dir)).toBe(false);
      // A live process's name is never swept (this one's here): it may be writing it, so its folder stays.
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "SKILL.md"), skillBody());
      writeFileSync(join(dir, `.SKILL.md.${process.pid}.tmp`), "mine");
      expect(placeSkill(sys, "remove").state).toBe("removed");
      expect(existsSync(join(dir, `.SKILL.md.${process.pid}.tmp`))).toBe(true);
      rmSync(join(dir, `.SKILL.md.${process.pid}.tmp`));
      // A folder where SKILL.md goes: read says so, never "not there".
      mkdirSync(join(dir, "SKILL.md"), { recursive: true });
      expect(() => placeSkill(sys, "plan")).toThrow(`${join(dir, "SKILL.md")} is a folder, not a file.`);
      rmSync(join(dir, "SKILL.md"), { recursive: true });
      // A real add writes the body whole.
      expect(placeSkill(sys, "add").state).toBe("added");
      expect(readFileSync(join(dir, "SKILL.md"), "utf8")).toBe(skillBody());
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("on disk: a dead setup's leftover the sweep cannot delete stays where it is, and never blocks the skill", () => {
    const home = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    try {
      const sys: SetupSystem = { ...REAL_SETUP, home, env: {}, bin: "rightnow", platform: process.platform };
      const dir = join(home, ".claude", "skills", "rightnow");
      // A leftover under a dead pid's temp name that a delete refuses (here a folder that holds a file, as a file a virus
      // scan holds open refuses it).
      const held = join(dir, ".SKILL.md.999999.tmp");
      mkdirSync(held, { recursive: true });
      writeFileSync(join(held, "x"), "held");
      expect(placeSkill(sys, "add").state).toBe("added");
      expect(readFileSync(join(dir, "SKILL.md"), "utf8")).toBe(skillBody());
      expect(placeSkill(sys, "remove").state).toBe("removed");
      expect(existsSync(join(held, "x"))).toBe(true);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

// After an update the skill stays as an older rightnow wrote it: doctor and a finished login read its stamp, and only
// that one file, to say when setup agent would bring it up to date.
describe("the skill a later read finds", () => {
  test("no file is null, ours names the version on its stamp, and a file of the person's own or a link names none", () => {
    expect(skillInPlace(fakeSystem().sys)).toBeNull();
    expect(skillInPlace(fakeSystem({ files: { [FILE]: skillBody() } }).sys)).toEqual({ from: VERSION });
    expect(skillInPlace(fakeSystem({ files: { [FILE]: OLD } }).sys)).toEqual({ from: "2.4.0" });
    // A checkout with CRLF line ends is the same skill.
    expect(skillInPlace(fakeSystem({ files: { [FILE]: OLD.replace(/\n/g, "\r\n") } }).sys)).toEqual({ from: "2.4.0" });
    expect(skillInPlace(fakeSystem({ files: { [FILE]: "---\nname: rightnow\n---\nmine\n" } }).sys)).toEqual({ from: null });
    expect(skillInPlace(fakeSystem({ files: { [FILE]: skillBody() }, links: [DIR] }).sys)).toEqual({ from: null });
    // A stamp whose version is not a version's shape is no stamp, so nothing of it is ever printed.
    expect(skillInPlace(fakeSystem({ files: { [FILE]: OLD.replace("2.4.0", "2.4.0\u001b]0;x\u0007") } }).sys)).toEqual({ from: null });
  });

  test("only unedited generated instructions can show a same-version difference", () => {
    const old = "/first/rightnow", current = "/second/rightnow";
    for (const [before, after] of [[old, current], [old, "rightnow"], ["rightnow", current]] as const) {
      const original = skillBody(VERSION, before);
      const generated = original.replace(/\n/g, "\r\n");
      const inspect = (body: string, bin: string = after) => {
        const f = fakeSystem({ bin, files: { [FILE]: body } });
        const report = skillInPlace(f.sys);
        expect(f.placed).toEqual([]);
        expect(f.removed).toEqual([]);
        expect(f.files.get(FILE)).toBe(body);
        return report;
      };
      expect(inspect(generated)).toEqual({ from: VERSION, differentSetup: true });
      expect(inspect(generated, before)).toEqual({ from: VERSION });
      expect(inspect(original + "Personal notes\n")).toEqual({ from: VERSION });
      expect(inspect(original.replace(/ sha256:[a-f0-9]{64}/, ""))).toEqual({ from: VERSION });
      expect(inspect("My own instructions")).toEqual({ from: null });
      expect(inspect(skillBody("9.9.9", before))).toEqual({ from: "9.9.9" });
    }
  });

  test("Claude Code's folder moved by CLAUDE_CONFIG_DIR is read there, and a home that cannot be read reads as no file", () => {
    const moved = "/srv/claude-config";
    const there = join(moved, "skills", "rightnow", "SKILL.md");
    expect(skillInPlace(fakeSystem({ env: { CLAUDE_CONFIG_DIR: moved }, files: { [there]: OLD, [FILE]: skillBody() } }).sys)).toEqual({ from: "2.4.0" });
    const { sys } = fakeSystem({ files: { [FILE]: OLD } });
    const unread: SetupSystem = Object.defineProperty({ ...sys }, "home", { get: () => setupHome({ HOME: "" }, "linux", () => "") });
    expect(skillInPlace(unread)).toBeNull();
    const refused: SetupSystem = { ...sys, read: () => { throw errno("EACCES", "open"); } };
    expect(skillInPlace(refused)).toBeNull();
  });

  test("older is by major, minor and patch: this CLI's own version and a newer one are not older", () => {
    expect(skillOlder("2.4.0")).toBe(true);
    expect(skillOlder("2.6.9", "2.6.10")).toBe(true);
    expect(skillOlder(VERSION)).toBe(false);
    expect(skillOlder("99.0.0")).toBe(false);
  });
});

describe("a linked Claude Code folder", () => {
  test("on disk: a ~/.claude linked to another folder (dotfiles) is a folder, and the skill goes in through it", () => {
    const home = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    try {
      const real = join(home, "dotfiles", "claude");
      mkdirSync(real, { recursive: true });
      symlinkSync(real, join(home, ".claude"), process.platform === "win32" ? "junction" : "dir");
      const sys: SetupSystem = { ...REAL_SETUP, home, env: {}, bin: "rightnow", platform: process.platform };
      expect(placeSkill(sys, "plan").state).toBe("planned");
      expect(placeSkill(sys, "add").state).toBe("added");
      expect(readFileSync(join(real, "skills", "rightnow", "SKILL.md"), "utf8")).toBe(skillBody());
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe("a skill a newer rightnow wrote, or one edited by hand", () => {
  const NEWER = skillBody("2.6.99");

  test("a skill stamped by a newer rightnow is never moved back: kept, with its version, in a run and a dry run", async () => {
    const { sys, files, placed } = fakeSystem({ dirs: [".claude"], files: { [FILE]: NEWER } });
    expect(placeSkill(sys, "add")).toMatchObject({ state: "kept_changed", from: "2.6.99" });
    expect(placeSkill(sys, "plan")).toMatchObject({ state: "kept_changed", from: "2.6.99" });
    expect(placed).toEqual([]);
    expect(files.get(FILE)).toBe(NEWER);
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(r.text!.split("\n").slice(0, 4)).toEqual([
      `${m.wait} A newer rightnow (2.6.99) wrote this skill and it was left as it is`,
      `  This CLI is ${VERSION}. Run the newer CLI by its full path with --version.`,
      `  path         ${FILE}`,
      "  to replace   rightnow setup agent --force",
    ]);
  });

  test("--force replaces our own skill, edited or newer, but never a file the person wrote or a link", async () => {
    for (const have of [NEWER, skillBody() + "\nmy own line\n"]) {
      const { sys, files } = fakeSystem({ dirs: [".claude"], files: { [FILE]: have } });
      const r = await setupAgent(parse(["--force"], new Set(["dry-run", "remove", "force"])), io(), { sys, me: signedIn });
      expect(r.data).toMatchObject({ skill: { state: "updated" } });
      expect(files.get(FILE)).toBe(skillBody());
    }
    for (const o of [{ files: { [FILE]: "my own notes" } }, { links: [DIR] }]) {
      const { sys, placed } = fakeSystem({ dirs: [".claude"], ...o });
      const r = await setupAgent(parse(["--force"], new Set(["dry-run", "remove", "force"])), io(), { sys, me: signedIn });
      expect(r.data).toMatchObject({ skill: { state: "kept_theirs" } });
      expect(placed).toEqual([]);
    }
  });

  test("a copy git checked out with CRLF line ends is the same skill, never one edited by hand", () => {
    const crlf = (text: string) => text.replace(/\n/g, "\r\n");
    expect(placeSkill(fakeSystem({ files: { [FILE]: crlf(skillBody()) } }).sys, "add").state).toBe("already");
    const older = fakeSystem({ files: { [FILE]: crlf(skillBody("2.6.13")) } });
    expect(placeSkill(older.sys, "add")).toMatchObject({ state: "updated", from: "2.6.13" });
    expect(placeSkill(fakeSystem({ files: { [FILE]: crlf(skillBody("2.6.13")) } }).sys, "remove").state).toBe("removed");
  });

  test("--remove keeps a skill a newer rightnow wrote, as --force says, and names the line that removes it anyway", async () => {
    const { sys, files, removed } = fakeSystem({ dirs: [".claude"], files: { [FILE]: NEWER } });
    expect(placeSkill(sys, "remove")).toMatchObject({ state: "kept_changed", from: "2.6.99" });
    const r = await setupAgent(parse(["--remove"], new Set(["dry-run", "remove", "force"])), io(), { sys, me: signedIn });
    expect(r.text!.split("\n")).toEqual([`${m.wait} A newer rightnow (2.6.99) wrote this skill and it was left as it is`, `  path        ${FILE}`, "  to remove   rightnow setup agent --remove --force"]);
    expect(removed).toEqual([]);
    expect(files.get(FILE)).toBe(NEWER);
    const forced = await setupAgent(parse(["--remove", "--force"], new Set(["dry-run", "remove", "force"])), io(), { sys, me: signedIn });
    expect(forced.data).toMatchObject({ skill: { state: "removed", from: "2.6.99" } });
    expect(removed).toEqual([FILE]);
  });

  test("the line that replaces or removes our own skill keeps every flag the person gave: --target, --project, --workspace", async () => {
    const PROJ = resolve("/srv/proj");
    const PROJ_FILE = join(PROJ, ".claude", "skills", "rightnow", "SKILL.md");
    const flags = new Set(["dry-run", "remove", "force"]);
    const run = (args: string[]) => setupAgent(parse(args, flags), io(), { sys: fakeSystem({ folders: [PROJ], files: { [PROJ_FILE]: skillBody("2.6.99", "rightnow") } }).sys, me: signedIn });
    const row = (r: Result) => r.text!.split("\n").find((l) => /^ {2}to (?:replace|remove) /.test(l))?.replace(/^ {2}to (?:replace|remove) +/, "");
    expect(row(await run(["--project", "--workspace", "acme", "--dry-run"]))).toBe("rightnow setup agent --project --workspace acme --force");
    expect(row(await run(["--target", "claude", "--project", "--workspace", "acme"]))).toBe("rightnow setup agent --target claude --project --workspace acme --force");
    expect(row(await run(["--project", "--remove"]))).toBe("rightnow setup agent --project --remove --force");
  });

  test("--remove keeps our own skill edited by hand, and names the line that removes it anyway", async () => {
    const r = await setupAgent(parse(["--remove"], new Set(["dry-run", "remove", "force"])), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: skillBody() + "\nmine\n" } }).sys, me: signedIn });
    expect(r.text!.split("\n")).toEqual([`${m.wait} The RightNow skill was edited here and was left as it is`, `  path        ${FILE}`, "  to remove   rightnow setup agent --remove --force"]);
    const { sys, removed } = fakeSystem({ dirs: [".claude"], files: { [FILE]: skillBody() + "\nmine\n" } });
    const forced = await setupAgent(parse(["--remove", "--force"], new Set(["dry-run", "remove", "force"])), io(), { sys, me: signedIn });
    expect(forced.data).toMatchObject({ skill: { state: "removed" } });
    expect(removed).toEqual([FILE]);
  });

  test("a stamp that is not a version's shape is never printed: control codes and a huge number read as no version", async () => {
    for (const odd of ["\u001b]0;pwned\u0007", "9".repeat(40_000), "2.6.1\u202e", "1.2.3456789"]) {
      const have = skillBody().replace(STAMP_LINE, `<!-- written by rightnow setup agent ${odd} -->`).replace("# RightNow", "# RightNow old");
      const { sys } = fakeSystem({ dirs: [".claude"], files: { [FILE]: have } });
      const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys, me: signedIn });
      expect(dry.data).toMatchObject({ skill: { state: "planned", from: null } });
      expect(dry.text).not.toContain(odd.slice(0, 8));
      expect(dry.text!.length).toBeLessThan(400);
    }
  });
});

describe("the person's lines", () => {
  test("signed out after setup agent --workspace acme: the Next line keeps the workspace, as next does", async () => {
    const r = await setupAgent(parse(["--workspace", "acme"]), io({ tty: { out: false, err: false } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(r.text!.split("\n").at(-1)).toBe("Next: rightnow login --workspace acme");
    expect(r.next?.map((n) => n.argv)).toEqual([["rightnow", "login", "--workspace", "acme", "--json"]]);
  });

  test("the skill's wait: an error is read before its exit code, 4 and 5 are named, and 6 shows a human block only when there is one", () => {
    const body = skillBody();
    expect(body).toContain("When ok is false, read error.code and its hint first: an exit code names an outcome only when data.outcome is set.");
    expect(body).toContain("show the human block once per step");
    expect(body).toContain("Only the person presses Start or pays.");
    expect(body).toContain("For payment_pending or kit_clearing, wait without requesting a second payment");
    expect(body).toContain("Resume only the same confirmed run.");
    expect(body).toContain("Only signed_out with human.action sign_in allows one login");
  });
});
