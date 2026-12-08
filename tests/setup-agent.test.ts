import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { store } from "../src/auth/store.ts";
import { parse } from "../src/core/args.ts";
import { humanLines, type Io, type Result } from "../src/core/output.ts";
import { marks, paintLines } from "../src/core/style.ts";
import { VERSION } from "../src/core/version.ts";
import { NEVER, START_PROMPT } from "../src/agent/text.ts";
import { toolList } from "../src/mcp.ts";
import { placeSkill, setupAgent, signInLines, skillBody, type SetupDeps, type SetupSystem } from "../src/setup/agent.ts";
import { fakeApi } from "./fake-api.ts";

// `rightnow setup agent`: only the skill, only the host it runs in, the prompt's Never lines word
// for word, nothing over a file the person wrote or a link, --dry-run and --remove, and twice changes nothing.

const HOME = "/srv/test-home";
const DIR = join(HOME, ".claude", "skills", "rightnow");
const FILE = join(DIR, "SKILL.md");
const TOKEN = "at_" + "s1e2t3u4".repeat(6);

function fakeSystem(o: { onPath?: string[]; dirs?: string[]; files?: Record<string, string>; links?: string[]; env?: Record<string, string> } = {}) {
  const files = new Map(Object.entries(o.files ?? {}));
  const placed: string[] = [];
  const removed: string[] = [];
  const sys: SetupSystem = {
    home: HOME,
    env: o.env ?? {},
    which: (cmd) => ((o.onPath ?? []).includes(cmd) ? `/usr/bin/${cmd}` : null),
    exists: (path) => (o.dirs ?? []).some((d) => join(HOME, d) === path) || files.has(path),
    isLink: (path) => (o.links ?? []).includes(path),
    read: (path) => files.get(path) ?? null,
    placeFile: (path, body) => {
      placed.push(path);
      files.set(path, body);
    },
    removeFile: (path) => {
      removed.push(path);
      files.delete(path);
    },
  };
  return { sys, files, placed, removed };
}

const io = (o: Partial<Io> = {}): Io => ({ out: () => {}, err: () => {}, json: false, entry: "shell", tty: { out: true, err: true }, ...o });
const signedIn = async () => ({ workspace: "Acme", slug: null, can_request: true });
const m = marks();
/** Our own skill as an older CLI wrote it. */
const OLD = skillBody().replace(`setup agent ${VERSION} -->`, "setup agent 2.4.0 -->").replace("# RightNow", "# RightNow old");

describe("the skill", () => {
  test("it carries the pasted prompt's Never lines word for word, from the same constant, and the CLI's version", () => {
    expect(START_PROMPT).toContain(NEVER);
    expect(skillBody()).toContain(NEVER);
    expect(skillBody()).toContain(`<!-- written by rightnow setup agent ${VERSION} -->`);
    expect(skillBody().startsWith("---\nname: rightnow\n")).toBe(true);
  });

  test("added, then already set: the second run moves nothing", () => {
    const { sys, files, placed } = fakeSystem({ dirs: [".claude"] });
    expect(placeSkill(sys, "add").state).toBe("added");
    expect(files.get(FILE)).toBe(skillBody());
    expect(placeSkill(sys, "add").state).toBe("already");
    expect(placed).toEqual([FILE]);
  });

  test("our own older skill is updated and names the version it came from", () => {
    const old = skillBody().replace(`setup agent ${VERSION} -->`, "setup agent 2.4.0 -->").replace("# RightNow", "# RightNow old");
    const { sys } = fakeSystem({ files: { [FILE]: old } });
    expect(placeSkill(sys, "add")).toMatchObject({ state: "updated", from: "2.4.0" });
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
    const old = skillBody().replace(`setup agent ${VERSION} -->`, "setup agent 2.4.0 -->").replace("# RightNow", "# RightNow old");
    const { sys, files, placed, removed } = fakeSystem({ files: { [FILE]: old, [NOTES]: "mine" } });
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

  test("inside Claude Code: the skill, the sign-in, the next command on its own line, and the other agents only named", async () => {
    const { sys } = fakeSystem({ env: { CLAUDECODE: "1" }, dirs: [".claude", ".cursor"] });
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(r.text!.split("\n")).toEqual([
      `${m.done} Installed RightNow skill to ${FILE}`,
      "  workspace    Acme",
      "  also found   Cursor (paste the prompt from the console there)",
      "Next: rightnow check <org/name> --gpu <kind> --count <n>",
    ]);
    expect(r.data).toMatchObject({ target: "claude", skill: { state: "added" }, signed_in: true });
  });

  test("each colour means one thing: the skill line done, the next command dim, the missing sign-in the person's step", async () => {
    const tag = (text: string) => paintLines(text, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain");
    const signed = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: signedIn });
    expect(tag(signed.text!)).toEqual(["32", "plain", "2"]);
    const not = await setupAgent(parse([]), io({ tty: { out: false, err: false } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(not.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, `${m.wait} Not signed in`, "Next: rightnow login --request"]);
    expect(tag(not.text!)).toEqual(["32", "33", "2"]);
    expect(not.data).toMatchObject({ skill: { state: "added" }, signed_in: false });
  });

  test("already there, and our own older skill updated with the version it moved from", async () => {
    const already = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: skillBody() } }).sys, me: signedIn });
    expect(already.text!.split("\n")).toEqual([`${m.done} RightNow skill already in ${FILE}`, "  workspace   Acme", "Next: rightnow check <org/name> --gpu <kind> --count <n>"]);
    const updated = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: OLD } }).sys, me: signedIn });
    expect(updated.text!.split("\n")).toEqual([
      `${m.done} Updated RightNow skill in ${FILE}`,
      `  version     2.4.0 to ${VERSION}`,
      "  workspace   Acme",
      "Next: rightnow check <org/name> --gpu <kind> --count <n>",
    ]);
  });

  test("a dry run says so first, then what a real run would do to the file", async () => {
    const dry = (o: Parameters<typeof fakeSystem>[0], me: SetupDeps["me"] = signedIn) => setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem(o).sys, me });
    expect((await dry({ dirs: [".claude"] })).text!.split("\n")).toEqual([`${m.going} Dry run: nothing was changed`, `  would add   ${FILE}`, "  workspace   Acme"]);
    expect((await dry({ dirs: [".claude"], files: { [FILE]: OLD } })).text!.split("\n")).toEqual([
      `${m.going} Dry run: nothing was changed`,
      `  would write   ${FILE}`,
      `  version       2.4.0 to ${VERSION}`,
      "  workspace     Acme",
    ]);
    expect((await dry({ dirs: [".claude"] }, async () => null)).text!.split("\n")).toEqual([`${m.going} Dry run: nothing was changed`, `  would add   ${FILE}`, `${m.wait} Not signed in`]);
    expect((await dry({ dirs: [".claude"], files: { [FILE]: "my own notes" } })).text!.split("\n")).toEqual([
      `${m.going} Dry run: nothing was changed`,
      `${m.wait} A skill named rightnow is already there and was left as it is`,
      `  path        ${FILE}`,
      "  workspace   Acme",
    ]);
  });

  test("--remove says what it took away, or that there was nothing, or that the person's own skill stays", async () => {
    const remove = (o: Parameters<typeof fakeSystem>[0]) => setupAgent(parse(["--remove"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem(o).sys, me: signedIn });
    expect((await remove({ dirs: [".claude"], files: { [FILE]: skillBody() } })).text).toBe(`${m.done} Removed RightNow skill from ${FILE}`);
    expect((await remove({ dirs: [".claude"] })).text).toBe(`${m.going} No RightNow skill at ${FILE}`);
    expect((await remove({ dirs: [".claude"], files: { [FILE]: "my own notes" } })).text).toBe(`${m.wait} A skill named rightnow is already there and was left as it is\n  path   ${FILE}`);
  });

  test("inside another agent it writes nothing and says where to paste the prompt", async () => {
    const { sys, placed } = fakeSystem({ env: { CURSOR_TRACE_ID: "x" }, dirs: [".claude", ".cursor"] });
    const r = await setupAgent(parse([]), io(), { sys, me: signedIn });
    expect(placed).toEqual([]);
    expect(r.text).toContain("Cursor reads its skills elsewhere");
  });

  test("no skill to set up here: the fact on a plain line, the person's step on a yellow line of its own, each within 80 columns", async () => {
    const tag = (text: string) => paintLines(text, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain");
    const vscode = await setupAgent(parse([]), io(), { sys: fakeSystem({ env: { TERM_PROGRAM: "vscode" }, dirs: [".claude"], onPath: ["code"] }).sys, me: signedIn });
    expect(vscode.text!.split("\n")).toEqual([
      `${m.going} VS Code reads its skills elsewhere: RightNow sets up Claude Code today`,
      `${m.wait} Paste the prompt from the console into VS Code instead`,
    ]);
    const bare = await setupAgent(parse([]), io(), { sys: fakeSystem().sys, me: signedIn });
    expect(bare.text!.split("\n")).toEqual([`${m.going} No Claude Code on this machine`, `${m.wait} Paste the prompt from the console into your coding agent instead`]);
    for (const r of [vscode, bare]) {
      expect(tag(r.text!)).toEqual(["plain", "33"]);
      for (const line of r.text!.split("\n")) expect([...line].length).toBeLessThanOrEqual(80);
    }
    // The JSON stays as it was: no target, no skill, the agents found.
    expect(vscode.data).toEqual({ target: null, skill: null, signed_in: null, found: ["Claude Code", "VS Code"] });
    expect(bare.data).toEqual({ target: null, skill: null, signed_in: null, found: [] });
  });

  test("Cursor, VS Code and Codex all found: every line but the path's stays within 80 columns, in every state", async () => {
    const all = { env: { CLAUDECODE: "1" }, dirs: [".claude", ".cursor", ".codex"], onPath: ["code"] };
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem({ ...all, files: { [FILE]: OLD } }).sys, me: signedIn });
    expect(dry.text!.split("\n")).toEqual([
      `${m.going} Dry run: nothing was changed`,
      `  would write   ${FILE}`,
      `  version       2.4.0 to ${VERSION}`,
      "  workspace     Acme",
      "  also found    Cursor, VS Code, Codex (paste the prompt from the console there)",
    ]);
    for (const files of [{}, { [FILE]: skillBody() }, { [FILE]: OLD }, { [FILE]: "my own notes" }]) {
      for (const args of [[], ["--dry-run"], ["--remove"]]) {
        for (const me of [signedIn, async () => null]) {
          const r = await setupAgent(parse(args, new Set(["dry-run", "remove"])), io({ tty: { out: false, err: false } }), { sys: fakeSystem({ ...all, files }).sys, me });
          for (const line of r.text!.split("\n").filter((l) => !l.includes(FILE))) expect([...line].length).toBeLessThanOrEqual(80);
        }
      }
    }
  });

  test("a sign-in whose workspace has no name still shows, as ?, the way whoami shows it", async () => {
    const r = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => ({ workspace: "", slug: null, can_request: true }) });
    expect(r.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, "  workspace   ?", "Next: rightnow check <org/name> --gpu <kind> --count <n>"]);
    // The JSON keeps the name as it read it.
    expect(r.data).toMatchObject({ signed_in: true, workspace: "" });
  });

  test("our own skill at this same version, edited by hand: updated, with no version row", async () => {
    const edited = skillBody() + "\nmy own line\n";
    const real = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: edited } }).sys, me: signedIn });
    expect(real.text!.split("\n")).toEqual([`${m.done} Updated RightNow skill in ${FILE}`, "  workspace   Acme", "Next: rightnow check <org/name> --gpu <kind> --count <n>"]);
    expect(real.data).toMatchObject({ skill: { state: "updated", from: VERSION } });
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), io(), { sys: fakeSystem({ dirs: [".claude"], files: { [FILE]: edited } }).sys, me: signedIn });
    expect(dry.text!.split("\n")).toEqual([`${m.going} Dry run: nothing was changed`, `  would write   ${FILE}`, "  workspace     Acme"]);
    expect(dry.data).toMatchObject({ skill: { state: "planned", from: VERSION } });
  });

  test("not signed in, in a terminal: it signs in (with the workspace when given), then checks with one real call", async () => {
    const { sys } = fakeSystem({ dirs: [".claude"] });
    let asked: string | null | undefined;
    let done = false;
    const r = await setupAgent(parse(["--workspace", "acme"]), io(), { sys, me: async () => (done ? { workspace: "Acme", slug: "acme", can_request: true } : null), signIn: async (_io, ws) => { asked = ws; done = true; } });
    expect(asked).toBe("acme");
    expect(r.data).toMatchObject({ signed_in: true, workspace: "Acme", other_workspace: false });
    // Signed in to the workspace named: the order's next step, as always.
    expect(r.text!.split("\n").at(-1)).toBe("Next: rightnow check <org/name> --gpu <kind> --count <n>");
  });

  test("under --json, or in a dry run, it never starts a sign-in; a dry run writes nothing", async () => {
    for (const [args, o] of [[[], { json: true }], [["--dry-run"], {}]] as const) {
      const { sys, placed } = fakeSystem({ dirs: [".claude"] });
      let asked = false;
      const r = await setupAgent(parse([...args], new Set(["dry-run", "remove"])), io(o), { sys, me: async () => null, signIn: async () => void (asked = true) });
      expect(asked).toBe(false);
      expect(r.data).toMatchObject({ signed_in: false });
      if (args.length) expect(placed).toEqual([]);
    }
  });

  test("signed out under --json: next names the login an agent runs, with the workspace when given; no human block", async () => {
    const json = io({ json: true, tty: { out: false, err: false } });
    const plain = await setupAgent(parse([]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(plain.next?.map((n) => n.argv)).toEqual([["rightnow", "login", "--request", "--json"]]);
    expect(plain.human).toBeUndefined();
    expect(plain.data).toMatchObject({ signed_in: false, other_workspace: false });
    const pinned = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(pinned.next?.map((n) => n.argv)).toEqual([["rightnow", "login", "--request", "--workspace", "acme", "--json"]]);
    expect(pinned.next?.[0]?.arguments).toEqual({ request: true, workspace: "acme" });
    // A dry run signs nothing in, so it names no step; signed in, the next step is the person's line only.
    const dry = await setupAgent(parse(["--dry-run"], new Set(["dry-run", "remove"])), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
    expect(dry.next).toBeUndefined();
    expect((await setupAgent(parse([]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys, me: signedIn })).next).toBeUndefined();
  });

  test("--workspace while signed in to another workspace: the fact, the login that moves it, other_workspace, exit 0", async () => {
    const elsewhere = async () => ({ workspace: "Other Co", slug: "other", can_request: true });
    const r = await setupAgent(parse(["--workspace", "acme"]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: elsewhere });
    expect(r.text!.split("\n")).toEqual([
      `${m.done} Installed RightNow skill to ${FILE}`,
      "  workspace   Other Co",
      `${m.wait} Signed in to Other Co, not acme`,
      "Next: rightnow login --new --request --workspace acme",
    ]);
    const tag = (text: string) => paintLines(text, true, m).split("\n").map((l) => /^\u001b\[(\d+)m/.exec(l)?.[1] ?? "plain");
    expect(tag(r.text!)).toEqual(["32", "plain", "33", "2"]);
    expect(r.data).toMatchObject({ signed_in: true, workspace: "Other Co", other_workspace: true });
    expect(r.exit).toBeUndefined();
    expect(r.next?.map((n) => n.argv)).toEqual([["rightnow", "login", "--new", "--request", "--workspace", "acme", "--json"]]);
    // A slug RightNow does not name, or the one asked for, adds nothing: today's lines.
    for (const slug of [null, "acme"]) {
      const same = await setupAgent(parse(["--workspace", "acme"]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => ({ workspace: "Acme", slug, can_request: true }) });
      expect(same.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, "  workspace   Acme", "Next: rightnow check <org/name> --gpu <kind> --count <n>"]);
      expect(same.data).toMatchObject({ other_workspace: false });
      expect(same.next).toBeUndefined();
    }
    // Without --workspace another workspace is no mismatch.
    const unpinned = await setupAgent(parse([]), io(), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: elsewhere });
    expect(unpinned.data).toMatchObject({ other_workspace: false });
    expect(unpinned.text!.split("\n").at(-1)).toBe("Next: rightnow check <org/name> --gpu <kind> --count <n>");
  });

  test("the real sign-in read: whoami's slug names another workspace; a RIGHTNOW_TOKEN is unset first, never replaced by login", async () => {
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
      // A sign-in saved on this machine: login --new moves it to the workspace named.
      await store.write({ api: api.url, access_token: TOKEN, refresh_token: "rt_" + "r".repeat(30), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test Workspace" } });
      const saved = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys });
      expect(saved.data).toMatchObject({ signed_in: true, workspace: "Test Workspace", other_workspace: true });
      expect(saved.next?.[0]?.argv).toEqual(["rightnow", "login", "--new", "--request", "--workspace", "acme", "--json"]);
      expect(saved.text!.split("\n").at(-1)).toBe("Next: rightnow login --new --request --workspace acme");
      // Signed in by RIGHTNOW_TOKEN: the same fact, but login refuses while it is set, so the step unsets it first and
      // an agent gets no login to run.
      process.env.RIGHTNOW_TOKEN = TOKEN;
      const fixed = await setupAgent(parse(["--workspace", "acme"]), json, { sys: fakeSystem({ dirs: [".claude"] }).sys });
      expect(fixed.data).toMatchObject({ signed_in: true, workspace: "Test Workspace", other_workspace: true });
      expect(fixed.text!.split("\n").slice(-2)).toEqual([`${m.wait} Signed in to Test Workspace, not acme`, "Next: unset RIGHTNOW_TOKEN, then rightnow login --new --request --workspace acme"]);
      expect(fixed.next).toBeUndefined();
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
      expect(e.message).toBe("--workspace takes the workspace's slug, as the console's prompt gives it.");
      expect([placed, read, started]).toEqual([[], 0, 0]);
    }
  });

  test("--target takes only what it can set up today", async () => {
    const { sys } = fakeSystem();
    const e = await setupAgent(parse(["--target", "cursor"]), io(), { sys, me: signedIn }).catch((x) => x);
    expect(e.code).toBe("usage");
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

  test("no browser here and stdin not a terminal (login waits 0 s): the code and the next login still reach stderr", async () => {
    const api = fakeApi();
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    const keys = ["RIGHTNOW_API_URL", "RIGHTNOW_TOKEN", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN", "RIGHTNOW_NO_BROWSER"] as const;
    const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.assign(process.env, { RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: "", RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1" });
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
    const err: string[] = [];
    try {
      // stdout is a terminal, so setup starts the sign-in (the real login), and stdin is not one, so login waits 0 s.
      const r = await setupAgent(parse([]), io({ err: (s) => void err.push(s), tty: { out: true, err: false } }), { sys: fakeSystem({ dirs: [".claude"] }).sys, me: async () => null });
      const shown = err.join("\n");
      expect(shown).toContain("BCDF-GHJK");
      expect(shown).toContain(`${api.url}/device`);
      // The login's own next step, which only its Result carries.
      expect(shown).toContain("Then run: rightnow login --wait 90 --request");
      expect(api.deviceScopes).toEqual(["optimizations:request"]);
      expect(r.text!.split("\n")).toEqual([`${m.done} Installed RightNow skill to ${FILE}`, `${m.wait} Not signed in`, "Next: rightnow login --request"]);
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
