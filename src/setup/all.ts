import { isAbsolute, join } from "node:path";
import { VERSION } from "../core/version.ts";
import { bool, only, type Parsed } from "../core/args.ts";
import { agentHost } from "../core/agent.ts";
import { CliError, usage } from "../core/errors.ts";
import { heldToNpm } from "../core/npm-program.ts";
import { commandLine, humanWaitLine, lineShell, mcpEntry, nextLine, nextStep, ownLine, type Io, type McpMode, type Result } from "../core/output.ts";
import { colourOn, marks, paintLines, rows } from "../core/style.ts";
import { answeredYes, type Keyboard } from "../core/yes.ts";
import { personHere } from "../profiles/profiles.ts";
import { accessOf, checkExample, displayablePath, entryBin, hostsFound, placeSkill, REAL_SETUP, reportCopy, signedIn, signInGuidance, skillDir, skillNewer, type SetupDeps, type SetupSystem } from "./agent.ts";
import { AGENT_FILES, agentHere, doEntry, planEntry, type EntryPlan, type Why } from "./entries.ts";

/**
 * `rightnow setup`: every coding agent on this computer. It shows the agents that it found, each file that it would write with its
 * whole path, and the line that takes it all back, and then it asks once. Claude Code gets the skill (setup/agent.ts), the others
 * one entry for our tools (setup/entries.ts). An agent that is not in the list gets the entry printed.
 *
 * - Only a person at their own terminal says yes, and Enter is a no. In a coding agent, in an editor's terminal, over a pipe and
 *   with --json it prints what it would write and writes nothing. No flag changes that.
 * - `--remove` takes away what setup wrote, asks nothing more, and names what it left. The same rule says who may type it.
 * - No key and no sign-in goes into any of the files. The sign-in comes after them, as in `setup agent`.
 */

export interface AllDeps extends SetupDeps {
  /** Whether a person sits here (profiles.ts personHere). A test says it. */
  person?: boolean;
  /** Where the question stands and is answered. */
  keyboard?: Keyboard;
}

/** One agent's file, as the answer carries it: closed words, its path and our own entry. Nothing that stands in it. */
interface Line {
  agent: string;
  path: string;
  state: "planned" | "added" | "updated" | "already" | "removed" | "absent" | "kept";
  change?: EntryPlan["change"];
  why?: Why | "newer";
  /** Our entry as it stands or would stand there. */
  entry?: string;
  old?: EntryPlan["old"];
  version?: string | null;
}
interface Piece { line: Line; does: (() => Why | null) | null }

const SKILL = "Claude Code";
const LEFT: Readonly<Record<NonNullable<Line["why"]>, string>> = {
  link: "it is a link, or it has a second name",
  others: "another account can write there",
  not_a_file: "no plain file can stand there",
  too_large: "it is too large for a settings file",
  unreadable: "it cannot be read",
  not_plain: "it has comments in it, or it does not read as settings",
  own_entry: "what is named rightnow there is your own",
  newer: "a newer rightnow wrote it",
  changed: "it changed after you saw it. Run this again",
  not_writable: "it may not be written",
  disk_full: "the disk is full",
  not_written: "it could not be written",
  not_installed: "the agent is not here",
};
const CHANGE: Readonly<Record<NonNullable<Line["change"]>, string>> = {
  create: "a new file with our one entry", add: "our one entry is added, all else stays", renew: "our old entry is written anew, all else stays",
  take: "our entry goes, all else stays", delete: "goes as a whole, it holds only our entry",
};
const SKILL_CHANGE: Readonly<Record<NonNullable<Line["change"]>, string>> = {
  create: "a new file: how to work with RightNow", add: "", renew: "our own file is written anew", take: "", delete: "our own file goes",
};
/** What became of it, once it is done. */
const DID: Partial<Record<Line["state"], string>> = { added: "written", updated: "written anew", removed: "taken away" };
const says = (l: Line): string => DID[l.state] ?? (l.state === "kept" ? `left as it is: ${l.agent === SKILL && l.why === "own_entry" ? "it is your own, or you changed it" : LEFT[l.why!]}`
  : l.state === "already" ? "is in place" : l.state === "absent" ? "nothing of ours is there" : (l.agent === SKILL ? SKILL_CHANGE : CHANGE)[l.change!]);

/** The skill, planned without a change: its own step (placeSkill) decides what is ours, and its refusals are one more file that was left. */
function skillPiece(sys: SetupSystem, remove: boolean, show: boolean): Piece {
  const path = join(skillDir(sys), "SKILL.md"), there = sys.kind(path) !== null;
  const line = (state: Line["state"], more: Partial<Line> = {}): Line => ({ agent: SKILL, path, state, ...more });
  const step = (mode: "plan" | "add" | "remove"): Line => {
    try {
      const r = placeSkill(sys, mode);
      const stamp = show ? { version: r.from } : {};
      if (r.state === "kept_theirs" || r.state === "kept_changed") return line("kept", { ...stamp, why: r.from !== null && skillNewer(r.from) ? "newer" : "own_entry" });
      return line(r.state, { ...stamp, change: remove ? "delete" : there ? "renew" : "create" });
    } catch (e) {
      if (!(e instanceof CliError) || e.code !== "skill_blocked") throw e;
      return line("kept", { why: e.data?.reason === "not_writable" ? "not_writable" : "not_a_file" });
    }
  };
  const plan = step("plan");
  if (remove && (plan.why === "not_a_file" || (plan.state !== "kept" && !there))) return { line: line("absent"), does: null };
  if (plan.state === "kept" || (plan.state === "already" && !remove)) return { line: { ...plan, change: undefined }, does: null };
  return { line: { ...plan, state: "planned" }, does: () => { const r = step(remove ? "remove" : "add"); return r.state === "kept" ? r.why as Why : null; } };
}

function filePiece(plan: EntryPlan, platform: string): Piece {
  const { agent, path, state, change, why, old, block } = plan;
  return { line: { agent, path, state, change, why, old, entry: block }, does: state === "planned" ? () => doEntry(plan, platform) : null };
}
const DONE: Readonly<Record<NonNullable<Line["change"]>, Line["state"]>> = { create: "added", add: "added", renew: "updated", take: "removed", delete: "removed" };

/** The agents' names in one column, each with its whole path and under it what happens there. */
function table(lines: readonly Line[], mark: (l: Line) => string = () => ""): string[] {
  const wide = Math.max(...lines.map(l => l.agent.length));
  return lines.flatMap(l => {
    const m = mark(l), head = m === "" ? "  " : `${m} `;
    return [`${head}${l.agent.padEnd(wide)}  ${l.path}`, `${" ".repeat(wide + 4)}${says(l)}`,
      ...(l.old ? [`${" ".repeat(wide + 4)}It is an old one: an agent with a window gets a black one beside it.`, `${" ".repeat(wide + 4)}Today's: ${configLine(l.old.mode)}`] : [])];
  });
}
/** The line that prints the entry for any agent. `mode` keeps an entry with another list of tools at that. */
export const configLine = (mode: string | null = null): string => nextLine(nextStep(["mcp"], null, { config: true, ...(mode && { [mode.slice(2)]: true }) }));
/** What the tool server says once where an old entry of Windows started it (core/own-console.ts throughCmd). `mode`: the tools that it serves. */
export const oldStartNote = (mode: McpMode): string => "Tell the person once: the entry that starts these tools is of an old kind. It goes through a command window, which some apps keep on the screen for the whole session. " +
  `${configLine(mode === "full" || mode === "run-only" ? null : `--${mode}`)}${mode === "run-only" ? ", with the --run-only options that it has now," : ""} prints today's entry, which needs no such window. ` +
  (mode === "full" ? "In their own terminal rightnow setup shows it and writes it after their yes. " : "") + "The window goes once the app has started the tools anew. Nothing was changed or ended here.";

export async function setupAll(p: Parsed, io: Io, deps: AllDeps = {}): Promise<Result> {
  return reportCopy(deps.sys ?? REAL_SETUP, await configureAll(p, io, deps));
}

async function configureAll(p: Parsed, io: Io, deps: AllDeps): Promise<Result> {
  const show = bool(p, "show");
  if (p.flags.has("show") && !show) throw usage("Use --show without a value.");
  only(p, show ? ["show"] : ["dry-run", "remove"]);
  // What a coding agent reads changes only by the person's own hand: never from a tool call.
  if (io.entry !== "shell") throw usage("rightnow setup changes what your coding agents read, so it runs only in your own shell.", "Ask the person to run rightnow setup in their terminal.");
  const sys = deps.sys ?? REAL_SETUP, m = marks(), remove = bool(p, "remove"), dry = bool(p, "dry-run");
  const person = !show && !dry && !io.json && (deps.person ?? personHere(io, sys.env));
  const here = AGENT_FILES.filter(a => a.command !== null && (remove || agentHere(a, sys))), hosts = hostsFound(sys);
  // The entry names our own program, and after npm on Windows npm's starter looks at that one first.
  if (!remove && !show) await (deps.held ?? heldToNpm)(entryBin(sys), sys.platform);
  const entry = mcpEntry(entryBin(sys), sys.platform), want = entry.mcpServers.rightnow;
  const found = [...(hosts.includes(SKILL) ? [SKILL] : []), ...AGENT_FILES.filter(a => agentHere(a, sys)).map(a => a.name)];
  const pieces = [...(remove || hosts.includes(SKILL) ? [skillPiece(sys, remove, show)] : []), ...here.map(a => filePiece(planEntry(a, sys, remove ? null : want), sys.platform))]
    .filter(x => !remove || x.line.state !== "absent");
  if (![want.command, ...pieces.map(x => x.line.path)].every(displayablePath)) throw usage("A path here cannot be shown safely.", "Use a path without control characters.");
  const open = pieces.filter(x => x.does !== null), all = pieces.map(x => x.line);

  if (show) {
    // A tools entry has no stamp. Only a direct reference to this executable identifies its version.
    const agents = all.map(({ agent, path, state, change, why, version, old }) => {
      const kind = agent === SKILL ? "guide" : "tools";
      const installed = state === "already" || change === "renew" || version || old ? true
        : state === "planned" ? false : null;
      if (kind === "tools" && state === "already" && isAbsolute(want.command) && want.command === entryBin(sys)) version = VERSION;
      return { agent, path, state, change, why, kind, installed, version: version ?? null };
    });
    const lines = agents.map(l => {
      const have = l.installed === false ? "missing" : l.installed === null ? "unconfirmed" : l.version ?? "version unknown";
      const next = l.state === "already" ? "no change" : l.state === "kept" ? says(l)
        : l.change === "renew" ? "would update" : "would add";
      return `${l.agent}  ${l.kind}  ${have}  ${next}\n  ${l.path}`;
    });
    return { command: "setup agent", data: { target: null, dry_run: true, signed_in: null, setup_version: VERSION, agents, found },
      text: [`RightNow setup ${VERSION}`, ...(lines.length ? lines : ["No coding agents found."]), "Nothing was changed."].join("\n") };
  }

  const back = nextLine(nextStep(["setup"], null, { remove: true }));
  const block = JSON.stringify(entry, null, 2).split("\n").map(l => "  " + l);
  const title = remove ? "The files that rightnow setup writes on this computer" : "Coding agents on this computer";
  const known = agentHost(sys.env);
  /** Our entry for each of these files, in the form of that file. */
  const blocks = (lines: readonly Line[]): string[] => lines.flatMap(l => l.entry === undefined ? [] : ["", `In ${l.path}:`, ...l.entry.split("\n").map(x => "  " + x)]);
  /** A file of theirs that was left and has no entry named rightnow that we saw: the person puts ours in, or looks for it. */
  const left = (lines: readonly Line[]): Line[] => lines.filter(l => l.state === "kept" && l.agent !== SKILL && l.why !== "own_entry");
  const list = all.length ? [title, ...table(all)] : [remove ? `${m.going} rightnow setup wrote nothing here.` : `${m.going} No coding agent that rightnow knows is on this computer.`];
  const check = () => `Use your public model's name and GPU type.\n  ${ownLine("check", "ORG/NAME", "--gpu", "KIND")}`;
  const data = (wrote: boolean, more: Record<string, unknown> = {}): Record<string, unknown> => ({ target: null, dry_run: !wrote, agents: pieces.map(x => x.line), ...(!remove && { entry }), found, signed_in: null, ...more });

  if (!person || (open.length === 0 && (remove || all.length === 0))) {
    const type = commandLine([sys.bin, "setup", ...(remove ? ["--remove"] : [])], lineShell(sys.platform, sys.env));
    const where = sys.platform === "win32" ? "Windows Terminal" : "a terminal of their own";
    return { command: "setup agent", data: data(false), text: [
      ...list, ...(remove ? [] : blocks([...open.map(x => x.line), ...left(all)])),
      ...(!remove && (all.length === 0 || (!person && known === null)) ? ["", "For any other agent that starts local tools (MCP):", ...block] : []),
      ...(remove && left(all).length > 0 ? ["", "Look there yourself for an entry named rightnow."] : []),
      ...(!remove && all.length > 0 ? ["", "No key and no sign-in goes into these files.", `Back again: ${back}`] : []),
      ...(!person && open.length > 0 ? ["", `${m.going} Nothing was ${remove ? "taken away" : "written"}.`, `${m.wait} ${dry ? "To do it" : "Only the person does it"}: in ${where}, outside an editor and an agent, type`, `  ${type}`] : []),
      ...(all.length === 0 && !remove ? ["", person ? check() : `Next: ${nextLine(nextStep(["guide"], null))}`] : []),
    ].join("\n"), ...(!dry && open.length > 0 && { exit: "refused" as const, exitMeans: `Nothing was ${remove ? "taken away" : "written"}. Only the person does it, in a terminal of their own.` }) };
  }

  const err = (lines: string[]): void => io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));
  if (open.length > 0 && !remove) {
    err([...list, "", `The entry starts: ${commandLine([want.command, ...want.args], lineShell(sys.platform, sys.env))}`, "No key and no sign-in goes into these files.",
      `For any other agent: ${configLine()}`, `Back again: ${back}`, ""]);
    const yes = await answeredYes(open.length === 1 ? "Write it? [y/N] " : "Write them? [y/N] ", io.signal, false, deps.keyboard);
    if (yes !== true) return { command: "setup agent", data: data(false), text: `${m.going} Nothing was written.${yes === false ? "\n" + check() : ""}`, ...(yes === null && { exit: "stopped" as const }) };
  }
  for (const x of open) {
    const why = x.does!();
    x.line = { ...x.line, ...(why === null ? { state: DONE[x.line.change!] } : { state: "kept", why }) };
  }
  const now = pieces.map(x => x.line), wrote = now.some(l => ["added", "updated", "removed"].includes(l.state)), failed = open.some(x => x.line.state === "kept");
  const told = table(now, l => l.state === "kept" ? m.wait : m.done);
  const exit = failed ? { exit: "machine" as const, exitMeans: "Not every file was changed. data.agents says which and why." } : {};
  if (remove) return { command: "setup agent", data: data(wrote), text: [...told, ...(left(now).length > 0 ? ["Look there yourself for an entry named rightnow."] : []), ...(wrote ? ["Start the agents again, so that they read it."] : [])].join("\n"), ...exit };

  const { who, reused, failed: unread, stopped, pending } = await signedIn(io, deps, `${m.going} Still reading this machine's sign-in from RightNow...`, null, true);
  const login = pending ?? nextStep(["login"], null);
  return {
    command: "setup agent",
    data: data(wrote, { signed_in: unread !== null ? null : who !== null, workspace: who?.workspace ?? null, can_request: who?.can_request ?? false, sign_in_error: unread?.e.code ?? null }),
    text: [
      ...told, ...blocks(left(now)), ...(left(now).length > 0 ? [""] : []),
      ...(wrote ? ["Start the agents again, so that they read it."] : []),
      ...rows([["workspace", who === null ? null : who.workspace || "?"], ["sign-in", accessOf(who, reused)], ["back again", back]]),
      ...(unread !== null ? [`${m.wait} ${unread.read ? "Sign-in not read" : "Not signed in"}: ${unread.e.message.replace(/`/g, "")}`, ...signInGuidance(unread.e, false)]
        : who === null ? [`${m.wait} Not signed in${stopped ? ": the sign-in was stopped" : ""}`, `Next: ${humanWaitLine(nextLine(login, true), io)}`]
          : who.kitOnly ? [] : [checkExample(sys, who, false)]),
    ].join("\n"),
    ...(unread === null && who === null ? { next: [login] } : unread?.e.next ? { next: unread.e.next } : {}),
    ...(unread !== null ? { exit: unread.e.exit, exitMeans: "The sign-in did not finish. data.agents says what became of the files." } : stopped ? { exit: "stopped" as const } : exit),
  };
}
