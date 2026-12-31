import { execFile, spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { delimiter, isAbsolute, join, sep, win32 } from "node:path";
import { npmPackage, upgradeExample, upgradeGuide } from "./api/client.ts";
import type { Command } from "./commands.ts";
import { bool, only, str } from "./core/args.ts";
import { childEnv } from "./core/child.ts";
import { CliError, usage } from "./core/errors.ts";
import { homeFolder } from "./core/files.ts";
import type { Io, Result } from "./core/output.ts";
import { outsideProject, personsOwn, systemPath, systemProgram, windowsFolder, type Look, type ProjectProgram } from "./core/programs.ts";
import { answeredYes } from "./core/yes.ts";
import type { PlainLine, UpgradeLine } from "./leave-tool.ts";
import { newerThan, RELEASE, releaseNotes, upgradeNote } from "./newer.ts";
import { personHere } from "./profiles/profiles.ts";
import { NOTES, renewal, type Renewal } from "./renew.ts";

/** What runs the line, or why rightnow cannot start the first program on PATH. */
function launcher({ line, shell, npm }: PlainLine, look: Look): string[] | ProjectProgram | null {
  const system32 = win32.join(windowsFolder(look.env), "System32"), script = ["-o", "pipefail", "-c", line];
  if (npm) {
    const own = personsOwn("npm", look);
    return typeof own !== "string" ? own : look.platform === "win32" ? [win32.join(system32, "cmd.exe"), "/d", "/c", line] : [own, ...line.split(" ").slice(1)];
  }
  if (shell === "PowerShell") return [win32.join(system32, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; " + line];
  // In Git Bash the first bash of PATH is its own. Windows has another one, which belongs to a Linux inside it.
  const bash = shell ? personsOwn("bash", look) : systemProgram("bash", look);
  return typeof bash === "string" ? [bash, ...script] : bash;
}

export function starts(example: PlainLine, platform: string = process.platform): string[] | null {
  const argv = launcher(example, { platform });
  return Array.isArray(argv) ? argv : null;
}

/** What somebody set for one installation once. An upgrade asks for the newest version of this very copy. */
const FOR_ONE = ["RIGHTNOW_LOGIN", "RIGHTNOW_VERSION", "RIGHTNOW_ALLOW_OLD", "RIGHTNOW_ALLOW_UNSIGNED"];
/** What the installer gets of this environment: no token, nothing of an earlier installation's wishes, and a PATH without the folder somebody works in. */
export function installerEnv(env: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const own = Object.entries(childEnv(env)), path = own.find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";
  const folders = [...new Set(path.split(delimiter))].filter(at => isAbsolute(at) && outsideProject(at));
  return { ...Object.fromEntries(own.filter(([name]) => !["PATH", ...FOR_ONE].includes(name.toUpperCase()))), PATH: folders.join(delimiter) || systemPath({ env }), NoDefaultCurrentDirectoryInExePath: "1" };
}

/** Where npm keeps its global packages, by its own word. Null: it does not say. */
async function npmRoot(signal?: AbortSignal): Promise<string | null> {
  const [program, ...args] = starts({ line: "npm root -g", npm: true }) ?? [];
  if (!program) return null;
  return new Promise(resolve => execFile(program, args, { windowsHide: true, signal, timeout: 15_000, cwd: homeFolder(), env: installerEnv() as NodeJS.ProcessEnv }, (e, out) => resolve(e ? null : out.trim())));
}
/** Whether the line puts the new version in the place of the copy that runs now. npm does so only for its global one: a project's, npx's and another manager's lie elsewhere. */
async function renewsThis(example: UpgradeLine, path: string, root: typeof npmRoot, signal?: AbortSignal): Promise<boolean> {
  if (!example.npm) return example.by === "installer";
  const at = await root(signal), name = npmPackage(path);
  const real = (file: string): string => process.platform === "win32" ? realpathSync(file).toLowerCase() : realpathSync(file);
  try { return at !== null && name !== null && isAbsolute(at) && real(path).startsWith(real(join(at, name)) + sep); } catch { return false; }
}

// The line is chosen locally. No argument, version or response from the service enters a shell. It starts in the person's
// home, so nothing of the folder they work in is taken for a program or a setting, and without a token of theirs.
async function install(example: PlainLine, signal?: AbortSignal): Promise<boolean> {
  const [program, ...args] = starts(example) ?? [];
  if (!program) return false;
  return new Promise(resolve => {
    const child = spawn(program, args, { windowsHide: true, stdio: "ignore", signal, cwd: homeFolder(), env: installerEnv() as NodeJS.ProcessEnv });
    child.once("error", () => resolve(false));
    child.once("close", code => resolve(code === 0));
  });
}

/** `path` and `root`: the program that runs now, and what npm says of its folder. A test plays both. */
export async function upgradeHere(io: Io, person?: boolean, ask = answeredYes, run = install, path = process.execPath, root = npmRoot, look: Look = {}, news = upgradeNote()): Promise<Result> {
  const platform = look.platform ?? process.platform, env = look.env ?? process.env;
  const example = upgradeExample(platform, env, path), { line, shell, by, beforeUpgrade } = example;
  const data = { install: line, ...(shell && { shell }), ran: false, ...(news && { newer_version: news }) };
  const note = "This upgrades the RightNow CLI. rightnow update is for a kit.";
  const wait = "If an order runs on this computer, let it end first.";
  // The installer takes this address in place of ours, so whoever says yes reads it. A name or a password in it is not shown.
  const base = by === "installer" || by === null ? env.RIGHTNOW_INSTALL_BASE_URL : undefined, other = base && (URL.canParse(base) ? new URL(base).host || "an address that is not on the web" : "an address that does not read");
  const show = [note, ...(news ? [`New in ${news.version}: ${news.says}`] : []), wait, ...(other ? [`RIGHTNOW_INSTALL_BASE_URL is set, so it is fetched from ${other}.`] : []),
    ...(by === null || by === "npm" ? [upgradeGuide(platform, env, path)] : [...(by === "installer" ? [] : [`This copy came with ${by}.`]), ...(beforeUpgrade ? [beforeUpgrade] : []), ...(shell ? [shell] : []), line])].join("\n");
  const fromNpm = env.npm_command !== undefined;
  const start = !fromNpm && (by === "installer" || by === "npm") ? launcher(example, { ...look, platform }) : null;
  // Tell the agent about a different installer source without sharing the address.
  const handoff = (why?: string) => [
    wait,
    by === null ? "First confirm how this copy was installed. The line is for a standalone copy only."
      : by === "npm" ? "Use this line only for a global npm install. For a project or npx, use the original package in that context." : "",
    other && "RIGHTNOW_INSTALL_BASE_URL is set. Have the person check the download source on this computer.",
    beforeUpgrade, why, "Show the install line. Only the person runs it.",
  ].filter(Boolean).join(" ");
  if (start && !Array.isArray(start)) {
    const why = `${start.says} ${start.next}`;
    return { command: "upgrade", data: { ...data, next_step: handoff(why) }, text: `${show}\n\n${why}` };
  }
  if (fromNpm || io.json || io.entry !== "shell" || io.noQuestion || !(person ?? personHere(io, env))) {
    return { command: "upgrade", data: { ...data, next_step: handoff() }, text: show };
  }
  // A line that would put another copy beside this one, or that nothing here can start, is only shown.
  if (!start || !await renewsThis(example, path, root, io.signal)) return { command: "upgrade", data, text: `${show}\n\nNothing was installed. ${by === null || by === "npm" ? "Take the way that fits this copy." : "Run the line yourself."}` };
  io.err(show);
  if (!(await ask("Run this install line now? [y/N] ", io.signal)) || io.signal?.aborted)
    return { command: "upgrade", data, text: "Nothing was installed." };
  io.err("Installing.");
  if (!await run(example, io.signal))
    throw Object.assign(new CliError("refused", "The CLI installer did not finish successfully.", "refused",
      "Check the installed version with rightnow version.", { retry: false }), { person: `Run the line yourself, then check it with rightnow version:\n${line}` });
  return { command: "upgrade", data: { ...data, ran: true }, text: "The installer finished. Check this copy with rightnow version." };
}

export const CHANGELOG: Command = {
  words: ["changelog"], summary: "Read the last ten CLI release summaries offline.",
  params: [{ name: "since", type: "string", description: "Only versions newer than VERSION, such as 2.6.30." }],
  readOnly: true, shellOnly: true, sendsOut: false,
  async run(p) {
    only(p, ["since"]);
    const since = str(p, "since");
    if (since !== undefined && !RELEASE.test(since)) throw usage("Give --since a version such as 2.6.30.");
    const releases = releaseNotes().filter(note => since === undefined || newerThan(note.version, since));
    return { command: "changelog", data: { releases },
      text: releases.map(note => `rightnow ${note.version}\n${note.says}`).join("\n\n") || "No newer release notes in this copy." };
  },
};
export function upgradeCommand(copy: Renewal, person = personHere): Command {
  const flags = copy.enabled ? ["auto", "back", "notes"] : copy.showsMode ? ["auto"] : [];
  return {
    words: ["upgrade"], summary: "Show the CLI install line and ask before running it in your terminal.",
    params: copy.enabled ? [
      { name: "auto", type: "string", enum: ["off", "latest", "stable"], description: "Show the setting or choose off, latest (default) or stable (a week later)." },
      { name: "back", type: "boolean", description: "Restore the previous copy and turn off automatic updates." },
      { name: "notes", type: "boolean", description: "Read this version's release notes." },
    ] : copy.showsMode ? [{ name: "auto", type: "boolean", description: "Show how to renew this copy." }] : [],
    ...(copy.showsMode && { booleans: copy.enabled ? ["back", "notes"] : ["auto"] }),
    readOnly: false, changesMachine: true, shellOnly: true,
    async run(p, io) {
      only(p, flags);
      if (p.words.length > 1 || p.rest.length) throw usage("upgrade takes no arguments.");
      const given = flags.filter(f => p.flags.has(f));
      if (given.length > 1) throw usage("Use just one of --auto, --back or --notes.");
      if (!given.length) {
        copy.checkHold();
        return upgradeHere(io, undefined, answeredYes, (line, signal) => copy.manual(() => install(line, signal)));
      }
      if (given[0] !== "auto" && !bool(p, given[0]!)) throw usage("Use --back or --notes without a value.");
      if (given[0] === "notes") return { command: "upgrade",
        data: { version: copy.version, release_notes: NOTES }, text: "RightNow " + copy.version + "\n" + NOTES };
      const requirePerson = () => {
        if (!person(io, process.env)) throw new CliError("refused", "Change this copy in your own terminal.", "refused");
      };
      if (given[0] === "auto") {
        const mode = p.flags.get("auto") === true ? undefined : str(p, "auto");
        if (mode !== undefined && mode !== "off" && mode !== "latest" && mode !== "stable") throw usage("Choose off, latest or stable.");
        const manual = copy.manualLine();
        if (!copy.enabled || manual || mode === undefined) {
          const auto = copy.status();
          return { command: "upgrade", data: { auto_update: auto }, text: manual ?? `Automatic updates are set to ${auto.mode}. ${auto.reason}` };
        }
        requirePerson();
        copy.setMode(mode);
        return { command: "upgrade", data: { auto_update: copy.status() }, text: "Automatic updates set to " + mode + "." };
      }
      requirePerson();
      copy.checkHold();
      if (!await copy.change(null, true)) throw new CliError("refused", "The previous copy could not be restored.", "refused", "Check rightnow doctor.");
      return { command: "upgrade", data: { restored: true, mode: "off" }, text: "Restored the previous copy. Automatic updates are off." };
    },
  };
}

export const UPGRADE = upgradeCommand(renewal);
