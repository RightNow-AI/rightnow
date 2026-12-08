import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { bool, only, parse, str, type Parsed } from "../core/args.ts";
import { hostLabel } from "../core/agent.ts";
import { CliError, usage } from "../core/errors.ts";
import { humanLines, nextStep, shellQuote, type Io, type Result } from "../core/output.ts";
import { colourOn, marks, paintLines, rows, type Marks } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { NEVER } from "../agent/text.ts";
import type { Command } from "../commands.ts";

/**
 * `rightnow setup agent`: it installs what a coding agent reads in later
 * sessions, signs this machine in when it is not, and says so in a few short lines: a marked line, aligned rows, Next.
 *
 * - Only the host it runs in (Claude Code today: CLAUDECODE=1), or the one --target names. Other agents it finds are
 *   only named in a row. A host is added as a target only after its own docs say where it loads skills.
 * - Only the skill: ~/.claude/skills/rightnow/SKILL.md, stamped with this CLI's version, written through a name beside
 *   it and renamed into place. Only that one file is ever written or deleted: anything the person keeps beside it stays. No MCP entry and no permission rule is written anywhere: the agent drives the CLI through its own
 *   shell, whose wait outlasts a tool call, and the hosted MCP server will be the one entry named rightnow.
 * - The skill carries the pasted prompt's Never lines word for word, from the same constant (agent/never.md), so this
 *   way into a session never says less than the prompt.
 * - A skill folder or file that is a link, or a file the person wrote, is left as it is: the person gets the path.
 * - --dry-run changes nothing, --remove takes away only what it wrote, and running it twice changes nothing.
 * - It runs only from the person's own shell, never as a tool call, and writes no token anywhere.
 */

export const TARGETS = ["claude"] as const;
export type Target = (typeof TARGETS)[number];

/** What happened to the skill, as a closed word. */
export const SKILL_STATES = ["added", "updated", "already", "removed", "absent", "kept_theirs", "planned"] as const;
export type SkillState = (typeof SKILL_STATES)[number];

/** Everything setup touches on the machine, so a test runs it against a folder of its own. */
export interface SetupSystem {
  home: string;
  env: Record<string, string | undefined>;
  which(cmd: string): string | null;
  exists(path: string): boolean;
  isLink(path: string): boolean;
  read(path: string): string | null;
  /** Writes the file through a name beside it, then renames it into place: a reader never sees half of it. */
  placeFile(path: string, body: string): void;
  /** Deletes the one file, then its folder only when that folder is then empty. */
  removeFile(path: string): void;
}

export const REAL_SETUP: SetupSystem = {
  home: homedir(),
  env: process.env,
  which: (cmd) => Bun.which(cmd),
  exists: (path) => existsSync(path),
  isLink: (path) => {
    try {
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  },
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return null;
    }
  },
  placeFile: (path, body) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
    const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
    try {
      writeFileSync(tmp, body, { mode: 0o644 });
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
  },
  removeFile: (path) => {
    rmSync(path, { force: true });
    try {
      if (readdirSync(dirname(path)).length === 0) rmdirSync(dirname(path));
    } catch {
      // A folder that holds anything else, or is gone already, is left as it is.
    }
  },
};

/** The first line of the skill's body: whose file it is and which CLI wrote it. */
const MARK = "<!-- written by rightnow setup agent";
const stamp = (): string => `${MARK} ${VERSION} -->`;

/** The skill Claude Code reads: when to use RightNow, the three moves, and the prompt's Never lines word for word. */
export function skillBody(): string {
  return [
    "---",
    "name: rightnow",
    "description: Optimize a Hugging Face model with RightNow and serve the measured kit on the person's own GPUs. Use when the person asks to optimize a model they serve, make it faster or cheaper, or names RightNow.",
    "---",
    "",
    stamp(),
    "",
    "# RightNow",
    "",
    "Use the rightnow CLI with --json on every command. If rightnow is not found, call it by the full path its installer printed.",
    "",
    "1. Run `rightnow guide --json` and follow data.guide: find the model and the GPUs, ask the person ONE yes or no, then order.",
    "2. After the order, run `rightnow run RUN --wait --until done --timeout 86400 --json` as a background task. Its exit code says what happened: 0 the kit is ready, 3 no gain, 1 the job failed, 6 a step of the person's waits on the run page, 7 run it again.",
    "3. Tell the person the outcome in one line, and the run page link.",
    "",
    NEVER,
    "",
  ].join("\n");
}

/** Which agent hosts are on this machine, for the also found row: their command on PATH, or their folder. */
function hostsFound(sys: SetupSystem): string[] {
  const found: string[] = [];
  if (sys.which("claude") !== null || sys.exists(join(sys.home, ".claude"))) found.push("Claude Code");
  if (sys.which("cursor") !== null || sys.exists(join(sys.home, ".cursor"))) found.push("Cursor");
  if (sys.which("code") !== null) found.push("VS Code");
  if (sys.which("codex") !== null || sys.exists(join(sys.home, ".codex"))) found.push("Codex");
  return found;
}

/** The target: --target, else the host this runs in, else Claude Code when it is on the machine, else none. */
function targetOf(p: Parsed, sys: SetupSystem): Target | null {
  const t = str(p, "target");
  if (t !== undefined) {
    if (!(TARGETS as readonly string[]).includes(t)) throw usage(`--target takes ${TARGETS.join(", ")} today.`, "Leave it out to set up the agent this runs in.");
    return t as Target;
  }
  const here = hostLabel(sys.env);
  if (here === "Claude Code") return "claude";
  if (here !== null) return null;
  return hostsFound(sys).includes("Claude Code") ? "claude" : null;
}

const skillDir = (sys: SetupSystem): string => join(sys.home, ".claude", "skills", "rightnow");

export interface SkillReport {
  state: SkillState;
  path: string;
  /** The CLI version that wrote the file before, when it was ours. */
  from: string | null;
}

/** Puts the skill in place, or says what it would do, or takes it away: only ever its own file. */
export function placeSkill(sys: SetupSystem, mode: "add" | "plan" | "remove"): SkillReport {
  const dir = skillDir(sys);
  const file = join(dir, "SKILL.md");
  const have = sys.read(file);
  const ours = have !== null && have.includes(MARK);
  const from = ours ? (/<!-- written by rightnow setup agent (\S+) -->/.exec(have!)?.[1] ?? null) : null;
  // A link is never followed and never replaced: the move would turn it into a plain folder.
  if (sys.isLink(dir) || sys.isLink(file)) return { state: "kept_theirs", path: file, from: null };
  if (have !== null && !ours) return { state: "kept_theirs", path: file, from: null };
  if (mode === "remove") {
    if (!ours) return { state: "absent", path: file, from: null };
    sys.removeFile(file);
    return { state: "removed", path: file, from };
  }
  const want = skillBody();
  if (have === want) return { state: "already", path: file, from };
  if (mode === "plan") return { state: "planned", path: file, from };
  sys.placeFile(file, want);
  return { state: have === null ? "added" : "updated", path: file, from };
}

/** The signed-in workspace as whoami reads it, or null when this machine is not signed in. */
interface Me {
  workspace: string;
  /** The workspace's slug, or null when RightNow does not say (whoami checks its shape). */
  slug: string | null;
  can_request: boolean;
  /** The sign-in is RIGHTNOW_TOKEN, which login refuses to replace: a move to another workspace starts by unsetting it. */
  fixed?: boolean;
}

/** A workspace's slug, the one shape login's --workspace takes: anything else is refused here as login refuses it. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export interface SetupDeps {
  sys?: SetupSystem;
  /** Reads the sign-in with one real call (whoami). Null when this machine is not signed in. */
  me?: () => Promise<Me | null>;
  /** Signs this machine in, in the person's own terminal: the browser Allow, or a code over SSH. */
  signIn?: (io: Io, workspace: string | null) => Promise<void>;
}

async function realMe(): Promise<Me | null> {
  const { find } = await import("../commands.ts");
  try {
    const r = await find(["whoami"])!.cmd.run(parse([]), { out: () => {}, err: () => {}, json: true });
    const d = r.data as { workspace?: { name?: string; slug?: string | null }; can_request?: boolean };
    const fixed = process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "";
    return { workspace: d.workspace?.name ?? "", slug: typeof d.workspace?.slug === "string" ? d.workspace.slug : null, can_request: d.can_request === true, fixed };
  } catch (e) {
    if (e instanceof CliError && e.exit === "auth") return null;
    throw e;
  }
}

/**
 * A login that did not finish, as login itself shows it to a person (emit, core/output.ts): its text, its human block
 * and its tail. With no wait (stdin is not a terminal) that is the only place the page and the code show, or the page
 * already open. A finished sign-in shows nothing here: setup's own rows say where this machine is signed in.
 */
export function signInLines(r: Result): string[] {
  if ((r.data as { state?: unknown } | null)?.state === "signed_in") return [];
  return [...(r.text ? [r.text] : []), ...(r.human ? humanLines(r.human) : []), ...(r.tail ?? [])];
}

async function realSignIn(io: Io, workspace: string | null): Promise<void> {
  const { find } = await import("../commands.ts");
  const login = find(["login"])!.cmd;
  const r = await login.run(parse(["--request", ...(workspace !== null ? ["--workspace", workspace] : [])], new Set(login.booleans ?? [])), io);
  // On stderr, as login's own wait lines: stdout stays setup's lines.
  const lines = signInLines(r);
  if (lines.length) io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));
}

/**
 * The person's lines ("✓ Installed RightNow skill to <dir>"): one marked line for the skill, with its
 * path, then aligned rows, then a line of its own for the sign-in and one for the next command. paintLines colours a
 * whole line by its mark, so each fact gets the line its colour means: done green, the person's step yellow, Next dim.
 */
const SKILL_LINE: Readonly<Record<Exclude<SkillState, "kept_theirs" | "planned">, (path: string) => string>> = {
  added: (path) => `Installed RightNow skill to ${path}`,
  updated: (path) => `Updated RightNow skill in ${path}`,
  already: (path) => `RightNow skill already in ${path}`,
  removed: (path) => `Removed RightNow skill from ${path}`,
  absent: (path) => `No RightNow skill at ${path}`,
};
const KEPT_LINE = "A skill named rightnow is already there and was left as it is";
const DRY_RUN_LINE = "Dry run: nothing was changed";

/**
 * The skill's marked lines, and its path as a row when those lines do not carry it (a dry run, a skill kept as it is).
 * Row keys stay within 11 letters, so the also found row with every other agent found still fits 80 columns.
 */
function skillLines(skill: SkillReport, plan: boolean, m: Marks): { head: string[]; path: [string, string] | null } {
  const dry = plan ? [`${m.going} ${DRY_RUN_LINE}`] : [];
  if (skill.state === "kept_theirs") return { head: [...dry, `${m.wait} ${KEPT_LINE}`], path: ["path", skill.path] };
  if (plan || skill.state === "planned") {
    return { head: [`${m.going} ${DRY_RUN_LINE}`], path: [skill.state === "already" ? "already in" : skill.from !== null ? "would write" : "would add", skill.path] };
  }
  return { head: [`${skill.state === "absent" ? m.going : m.done} ${SKILL_LINE[skill.state](skill.path)}`], path: null };
}

export async function setupAgent(p: Parsed, io: Io, deps: SetupDeps = {}): Promise<Result> {
  only(p, ["target", "dry-run", "remove", "workspace"]);
  // What a coding agent reads changes only by the person's own hand: never from a tool call.
  if (io.entry !== "shell") {
    throw new CliError("usage", "setup agent changes what your coding agent reads, so it runs only in your own shell.", "usage", "Ask the person to run rightnow setup agent in their terminal.");
  }
  const sys = deps.sys ?? REAL_SETUP;
  const plan = bool(p, "dry-run");
  const remove = bool(p, "remove");
  if (plan && remove) throw usage("--dry-run and --remove go one at a time.");
  const workspace = str(p, "workspace") ?? null;
  // Before anything changes: a name or a capitalized slug would only reach a login that refuses it.
  if (workspace !== null && !SLUG.test(workspace)) throw usage("--workspace takes the workspace's slug, as the console's prompt gives it.");
  const target = targetOf(p, sys);
  const others = hostsFound(sys).filter((h) => h !== "Claude Code");
  const m = marks();

  if (target === null) {
    // The fact on a plain line, then the person's own step on a line of its own (yellow).
    const here = hostLabel(sys.env);
    const lines = [
      here !== null ? `${m.going} ${here} reads its skills elsewhere: RightNow sets up Claude Code today` : `${m.going} No Claude Code on this machine`,
      `${m.wait} Paste the prompt from the console into ${here ?? "your coding agent"} instead`,
    ];
    return { command: "setup agent", data: { target: null, skill: null, signed_in: null, found: hostsFound(sys) }, text: lines.join("\n") };
  }

  const skill = placeSkill(sys, remove ? "remove" : plan ? "plan" : "add");
  if (remove) {
    const { head, path } = skillLines(skill, false, m);
    return { command: "setup agent", data: { target, skill }, text: [...head, ...rows(path ? [path] : [])].join("\n") };
  }

  // The sign-in: read with one real call, and when there is none, signed in here (the browser Allow) in a terminal.
  const me = deps.me ?? realMe;
  let who = await me();
  if (who === null && !plan && !io.json && io.tty?.out === true) {
    await (deps.signIn ?? realSignIn)(io, workspace);
    who = await me();
  }

  const ok = skill.state === "added" || skill.state === "updated" || skill.state === "already";
  const { head, path } = skillLines(skill, plan, m);
  // The version a real run moves our own older skill from, in a dry run too. Our own skill at this same version, edited
  // by hand, has no move to show.
  const moved = skill.from !== null && skill.from !== VERSION && (skill.state === "updated" || skill.state === "planned") ? `${skill.from} to ${VERSION}` : null;
  // --workspace reaches only a sign-in setup starts. Signed in to another workspace already: that fact, and the login
  // that moves this machine to the one named, in place of the order's next step. A sign-in with no slug read adds nothing.
  // Signed in by RIGHTNOW_TOKEN, login refuses while it is set: the step is unsetting it first, and no next for an agent.
  const other = workspace !== null && who !== null && who.slug !== null && who.slug !== workspace;
  const fixed = who?.fixed === true;
  const move = `rightnow login --new --request --workspace ${shellQuote(workspace ?? "")}`;
  const lines = [
    ...head,
    // A sign-in whose workspace has no name still shows, as whoami shows it: "?".
    ...rows([...(path ? [path] : []), ["version", moved], ["workspace", who === null ? null : who.workspace || "?"], ["also found", others.length ? `${others.join(", ")} (paste the prompt from the console there)` : null]]),
    ...(who === null ? [`${m.wait} Not signed in`] : other ? [`${m.wait} Signed in to ${who.workspace || "?"}, not ${workspace}`] : []),
    ...(other
      ? [fixed ? `Next: unset RIGHTNOW_TOKEN, then ${move}` : `Next: ${move}`]
      : ok && who !== null
        ? ["Next: rightnow check <org/name> --gpu <kind> --count <n>"]
        : who === null && !plan
          ? ["Next: rightnow login --request"]
          : []),
  ];
  // The same step for an agent under --json: signIn() starts a sign-in only in a person's terminal.
  const next = other
    ? fixed
      ? []
      : [nextStep(["login"], null, { new: true, request: true, workspace: workspace! })]
    : who === null && !plan
      ? [nextStep(["login"], null, { request: true, workspace: workspace ?? undefined })]
      : [];
  return {
    command: "setup agent",
    data: { target, skill, signed_in: who !== null, workspace: who?.workspace ?? null, other_workspace: other, can_request: who?.can_request ?? false, found: hostsFound(sys), dry_run: plan },
    text: lines.join("\n"),
    ...(next.length ? { next } : {}),
  };
}

export const SETUP_AGENT_COMMAND: Command = {
  words: ["setup", "agent"],
  summary: "Set up the coding agent this runs in: it puts the RightNow skill where Claude Code reads it, stamped with this CLI's version, signs this machine in when it is not, and says so in one line. It writes no MCP entry and no token, keeps a skill the person wrote, and running it again changes nothing. Your own shell only: never a tool call.",
  params: [
    { name: "target", type: "string", enum: [...TARGETS], description: "The agent to set up: claude (Claude Code). Default: the one this runs in." },
    { name: "workspace", type: "string", description: "The workspace the sign-in must be in, by its slug, when it signs in." },
    { name: "dry-run", type: "boolean", description: "Say what it would change, and change nothing." },
    { name: "remove", type: "boolean", description: "Take away the skill it wrote, and nothing else." },
  ],
  booleans: ["dry-run", "remove"],
  readOnly: false,
  changesMachine: true,
  shellOnly: true,
  run: (p, io) => setupAgent(p, io),
};
