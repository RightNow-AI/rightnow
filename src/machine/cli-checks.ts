import { nextLine, nextStep } from "../core/output.ts";
import { BUN_RUNTIME_ENV } from "../core/packages.ts";
import { VERSION } from "../core/version.ts";
import { REAL_SETUP, skillInPlace, skillNewer, skillOlder, SKILL_DIFF, type InstalledSkill } from "../setup/agent.ts";
import { configLine } from "../setup/all.ts";
import { oldEntries } from "../setup/entries.ts";
import type { Check } from "./doctor.ts";

/** The checks doctor adds on rightnow itself, beside the machine's: each warns when false, and never fails (gradeOf). */
export const CLI_CHECK_IDS: ReadonlySet<string> = new Set(["agent_skill", "tools_entry", "bun_env"]);

/** A BUN_BE_BUN value Bun 1.4.2 reads as off: empty, 0, false, no or off, in any case. Any other turns it on. */
const BE_BUN_OFF = /^(?:|0|false|no|off)$/i;

/**
 * Which of BUN_RUNTIME_ENV Bun acts on in env, by name: BUN_OPTIONS with any value, BUN_BE_BUN with one it reads as on.
 * On Windows a name is the same in any case, as Bun reads it there.
 */
export function bunEnvSet(env: Record<string, string | undefined>, platform: string): (typeof BUN_RUNTIME_ENV)[number][] {
  const keys = Object.keys(env);
  const on = (name: string, v: string) => (name === "BUN_BE_BUN" ? !BE_BUN_OFF.test(v) : v !== "");
  return BUN_RUNTIME_ENV.filter((name) => keys.some((k) => (platform === "win32" ? k.toUpperCase() === name : k === name) && on(name, env[k] ?? "")));
}

/** What each variable does to rightnow, in a sentence: never its value. */
const BUN_DOES: Readonly<Record<(typeof BUN_RUNTIME_ENV)[number], string>> = {
  BUN_OPTIONS: "A preload BUN_OPTIONS names runs inside rightnow, and one that is not there stops every command.",
  BUN_BE_BUN: "BUN_BE_BUN starts the rightnow binary as Bun itself.",
};

/**
 * doctor's rows on rightnow itself, only when there is something to say:
 *
 * - agent_skill: our skill is in Claude Code's folder (setup agent's stamp). warn when a different version
 *   wrote it. A newer skill can name options this CLI lacks. No row without our skill.
 *   Its reason names setup agent by the line a finished sign-in prints (nextLine): the binary's full path when the
 *   installer put it in place, so it runs where that folder is not on PATH.
 * - tools_entry: on Windows, an agent's settings start our tools in the old way, through a command window (setup/entries.ts oldEntries).
 *   It names the agents and the line that prints today's entry, never a path, and changes nothing.
 * - bun_env: a variable Bun reads before rightnow starts is set here to a value it acts on. Named, never its value. No
 *   row when none is. From the release binary only BUN_OPTIONS reaches this row (a preload that is there, or other
 *   flags): a BUN_BE_BUN Bun reads as on makes the binary Bun before doctor runs, and npm's launcher drops both.
 */
export function cliChecks(
  env: Record<string, string | undefined> = process.env,
  platform: string = process.platform,
  skill: () => InstalledSkill | null = skillInPlace,
  entries: () => { agent: string; mode: string | null }[] = () => oldEntries({ ...REAL_SETUP, platform }),
): Omit<Check, "result">[] {
  const checks: Omit<Check, "result">[] = [];
  const installed = skill();
  const from = installed?.from ?? null;
  if (from === VERSION && installed?.differentSetup) {
    checks.push({ id: "agent_skill", state: "false", value: from, why: "This version wrote the Claude Code skill. " + SKILL_DIFF });
  } else if (from !== null && skillNewer(from)) {
    checks.push({ id: "agent_skill", state: "false", value: from,
      why: `This CLI is ${VERSION}. RightNow ${from} wrote the Claude Code skill. Use the newer CLI's full path with --version, then check its options with --json.` });
  } else if (from !== null) {
    checks.push(
      skillOlder(from)
        ? { id: "agent_skill", state: "false", value: from, why: `The RightNow skill in Claude Code's folder was written by rightnow ${from}, and this is ${VERSION}: it may not name what this version does. To bring it up to date, in your own terminal: ${nextLine(nextStep(["setup", "agent"], null))}.` }
        : { id: "agent_skill", state: "true", value: from, why: `The RightNow skill in Claude Code's folder was written by rightnow ${from}.` },
    );
  }
  const old = entries();
  if (old.length) {
    const lines = [...new Set(old.map(e => configLine(e.mode)))], whole = old.some(e => e.mode === null);
    checks.push({ id: "tools_entry", state: "false", value: old.map(e => e.agent).join(", "),
      why: `The settings of ${old.map(e => e.agent).join(" and ")} start RightNow's tools with an old entry. It goes through a command window, which some apps keep on the screen for the whole session. ${lines.join(" or ")} prints today's entry, which needs no such window.${whole ? ` In your own terminal ${nextLine(nextStep(["setup"], null))} shows it and writes it after your yes.` : ""} The window goes once the app has started the tools anew.` });
  }
  const set = bunEnvSet(env, platform);
  if (set.length) {
    const them = set.length > 1 ? "them" : "it";
    checks.push({ id: "bun_env", state: "false", value: set.join(" "), why: `rightnow is built with Bun, which reads ${set.join(" and ")} before rightnow starts. ${set.map((n) => BUN_DOES[n]).join(" ")} Unset ${them} where you run rightnow.` });
  }
  return checks;
}
