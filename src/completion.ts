import type { Command } from "./commands.ts";
import { usage } from "./core/errors.ts";
import type { Result } from "./core/output.ts";
import { RUN_ONLY_PARAMS } from "./core/run-only.ts";
import { GPU_WORDS } from "./list-words.ts";
import { COMPARISON_FLAGS } from "./remote.ts";
import bash from "./completion/bash.txt" with { type: "text" };
import zsh from "./completion/zsh.txt" with { type: "text" };
import fish from "./completion/fish.txt" with { type: "text" };
import powershell from "./completion/powershell.txt" with { type: "text" };
import scanner from "./completion/scanner.txt" with { type: "text" };

export const SHELLS = ["bash", "zsh", "fish", "powershell"] as const;
/**
 * What a person types to switch it on in the shell that is open now. Only the plain name is completed, so the line has it too.
 * The bash of macOS reads nothing from `source <(...)`. The script for zsh may leave with a return, which must not end the file
 * that holds the line, so that one is sourced. PowerShell loads a saved file.
 */
export const SWITCH_ON = {
  bash: 'eval "$(rightnow completion bash --human)"',
  zsh: "source <(rightnow completion zsh --human)",
  fish: "rightnow completion fish --human | source",
} as const;
/** PowerShell loads a file, so the script is saved first, in the person's own folder. */
const SAVED = "$HOME\\rightnow-completion.ps1";
export const POWERSHELL_ON = [`rightnow completion powershell --human > ${SAVED}`, `. ${SAVED}`] as const;

/** A first installation already records what was added. A repeat, preview or unfinished sign-in gets no hint. */
export function afterSetup(result: Result, env: Record<string, string | undefined> = process.env, platform: string = process.platform): Result {
  type Entry = { state: string };
  const d = result.data as { agents?: Entry[]; skill?: Entry; signed_in?: boolean; dry_run?: boolean; other_workspace?: boolean; workspace_unverified?: boolean; path_notice?: string[] };
  if ((result.exit && result.exit !== "ok") || !d.signed_in || d.dry_run || d.other_workspace || d.workspace_unverified || d.path_notice) return result;
  const entries = d.agents ?? (d.skill ? [d.skill] : []);
  if (!entries.some(e => e.state === "added") || entries.some(e => e.state === "already" || e.state === "updated")) return result;
  const shell = env.SHELL?.split(/[\\/]/).at(-1)?.toLowerCase().replace(/\.exe$/, "") ??
    (platform === "win32" ? (env.MSYSTEM ? "bash" : "powershell") : "");
  const line = shell === "bash" || shell === "zsh" || shell === "fish" ? SWITCH_ON[shell]
    : shell === "powershell" || shell === "pwsh" ? "rightnow completion powershell --help" : "rightnow help completion --all";
  return { ...result, tail: [...(result.tail ?? []), `For tab completion, run ${line}`] };
}
/** What keeps it for every new window, typed once. The person's own shell writes its file, never this program. */
export const KEEP_ON: Readonly<Record<(typeof SHELLS)[number], readonly string[]>> = {
  bash: [`echo '${SWITCH_ON.bash}' >> ~/.bashrc`],
  zsh: [`echo '${SWITCH_ON.zsh}' >> ~/.zshrc`],
  fish: [`echo '${SWITCH_ON.fish}' >> ~/.config/fish/config.fish`],
  // With -Force on a profile that is there New-Item would empty it, so it is made only where it is missing.
  powershell: ["if (!(Test-Path $PROFILE)) { New-Item $PROFILE -Force }", `Add-Content $PROFILE '. ${SAVED}'`],
};
type Subject = Pick<Command, "words" | "params">;
type Row = [string, string[]];
/** Of one command: the flags that only our own lines carry, understood and never offered, and what its other flags take from a closed list. */
type More = [string, string[], string[]];
/** One word of such a list. One with a space in it would need quotes, so a person types that one. */
const VALUE = /^[a-z0-9][a-z0-9._-]{0,47}$/;

function more(commands: readonly Subject[]): More[] {
  return commands.flatMap((c): More[] => {
    const flags = c.params.filter(p => !p.positional && !p.unoffered);
    const hidden = flags.filter(p => p.generated).map(p => "--" + token(p.name)).sort();
    const offers = flags.filter(p => !p.generated).flatMap(p => {
      const words = [...(p.enum ?? p.completes ?? [])].filter(word => VALUE.test(word) || word === GPU_WORDS);
      return words.length ? [`--${token(p.name)}:${words.join(",")}`] : [];
    }).sort();
    return hidden.length || offers.length ? [[c.words.map(token).join(" "), hidden, offers]] : [];
  }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

function token(value: string): string {
  if (typeof value !== "string" || value.length > 48 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)) throw new Error("Invalid completion metadata.");
  return value;
}

// Nothing from the user's line, a description, an example or a default becomes shell source.
// A trailing '=' is internal to the scanner. It marks a flag that consumes its next word.
function rows(commands: readonly Subject[]): Row[] {
  const roots = new Set<string>();
  const families = new Map<string, string[]>();
  const leaves = new Map<string, string[]>();
  for (const c of commands) {
    const words = c.words.map(token);
    const name = words.join(" ");
    if (!words.length || words.length > 2 || leaves.has(name)) throw new Error("Invalid completion metadata.");
    const root = words[0]!;
    if (root === "help") throw new Error("Invalid completion metadata.");
    roots.add(root);
    if (words[1]) families.set(root, [...(families.get(root) ?? []), words[1]]);
    const seen = new Set(["json", "human", "help", "version"]);
    const flags = c.params.filter((p) => !p.positional && !p.unoffered).map((p) => {
      const key = token(p.name);
      if (seen.has(key)) throw new Error("Invalid completion metadata.");
      seen.add(key);
      return "--" + key + (p.type === "boolean" ? "" : "=");
    });
    leaves.set(name, flags.sort());
  }
  // The dispatcher accepts help for any command or group, including help itself, and for the two pages beside them: all and environment.
  const names = [...roots, "help"].sort();
  const result: Row[] = [["@", names], ["help", [...names, "all", "environment"].sort()], ["help help", ["--all"]], ["help all", []], ["help environment", []]];
  for (const name of [...families.keys()].sort()) {
    if (leaves.has(name)) throw new Error("Invalid completion metadata.");
    const members = families.get(name)!.sort();
    result.push([name, members], ["help " + name, members]);
  }
  for (const name of [...leaves.keys()].sort()) {
    // --all shows every option in full. The command's own options only choose the form of its help, so none is offered here.
    result.push(["help " + name, ["--all"]]);
    const flags = leaves.get(name)!;
    if (name === "completion") {
      // The only positional values offered are the four fixed shell names.
      result.push([name, [...SHELLS]]);
      for (const shell of SHELLS) result.push([name + " " + shell, flags]);
    } else result.push([name, flags]);
  }
  return result;
}

export function completionScript(shell: string, commands: readonly Subject[]): string {
  if (!SHELLS.some((s) => s === shell)) throw usage("There is no completion script for that shell.", "Choose bash, zsh, fish or powershell.");
  const tree = rows(commands), extra = more(commands);
  const comparison = COMPARISON_FLAGS.map(name => "--" + token(name)).join(" ");
  const runOnly = RUN_ONLY_PARAMS.map(p => "--" + token(p.name)).join(" ");
  const each = (line: (name: string, hidden: string[], offers: string[]) => string) => extra.map(one => line(...one)).join("\n");
  const fill = (source: string, marker: string, text: string, rest = "") => source.replace(/\r\n/g, "\n").trimEnd()
    .replace("COMPARISON_FLAGS", comparison).replace("RUN_ONLY_FLAGS", runOnly).replace("# MORE", () => rest).replace(marker, () => text);
  if (shell === "powershell") {
    const table = tree.map(([name, items]) => "        '" + name + "' = '" + items.join(" ") + "'").join("\n");
    return fill(powershell, "# TABLE", table, each((name, hidden, offers) => `        '${name}' = @('${hidden.join(" ")}', '${offers.join(" ")}')`)) + "\n";
  }
  if (shell === "fish") {
    const table = tree.map(([name, items]) => "            case '" + name + "'\n                set -- items" +
      items.map((item) => " '" + item + "'").join("")).join("\n");
    const set = (name: string, items: string[]) => items.length ? `\n            set -- ${name}${items.map(item => ` '${item}'`).join("")}` : "";
    return fill(fish, "# TABLE", table, each((name, hidden, offers) => `        case '${name}'${set("hidden", hidden)}${set("offers", offers)}`)) + "\n";
  }
  const table = tree.map(([name, items]) => "            '" + name + "') items='" + items.join(" ") + "' ;;").join("\n");
  return fill(shell === "bash" ? bash : zsh, "# SCANNER", fill(scanner, "# TABLE", table,
    each((name, hidden, offers) => `        '${name}') hidden='${hidden.join(" ")} ' offers='${offers.join(" ")}' ;;`))) + "\n";
}
