import { usage, type CliError } from "./errors.ts";

/** Parsed command line: the command words, the flags, and the rest after `--`. */
export interface Parsed {
  words: string[];
  flags: Map<string, string | true>;
  rest: string[];
}

/**
 * A flag as a refusal may quote it back: its name only, never what follows its =, and only while it reads as a name (one
 * or two dashes, a letter, then at most 35 letters, digits, dashes or underscores). Anything else, such as a key pasted
 * where a flag goes, is never quoted. null: the refusal says "a flag" instead.
 */
export function flagShown(arg: string): string | null {
  const eq = arg.indexOf("=");
  const name = eq === -1 ? arg : arg.slice(0, eq);
  return /^--?[A-Za-z][A-Za-z0-9_-]{0,35}$/.test(name) ? name : null;
}

/**
 * A word a refusal may quote back: at most 36 letters, digits, dots, slashes, dashes or underscores, as a mistyped
 * command word or a run id reads. A key pasted in the wrong place is longer, so it is never quoted. null: say "a word".
 */
export function wordShown(word: string): string | null {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,35}$/.test(word) ? word : null;
}

/** The refusal of a flag this parser cannot read: its name when it reads as one, never its value. */
function notAFlag(arg: string, more = ""): CliError {
  const shown = flagShown(arg);
  return usage(`${shown === null ? "A flag given is not one this command reads." : `"${shown}" is not a flag this command reads.`}${more}`);
}

/**
 * A small, strict parser: `--name value`, `--name=value` and bare `--name` (true). A flag given twice is refused, so a
 * copied prompt that repeats a flag never runs with the wrong one silently. `--` ends the flags.
 */
export function parse(argv: readonly string[], booleans: ReadonlySet<string> = new Set()): Parsed {
  const words: string[] = [];
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const name = eq === -1 ? a.slice(2) : a.slice(2, eq);
      if (!/^[a-z][a-z0-9-]*$/.test(name)) throw notAFlag(a);
      if (flags.has(name)) throw usage(`${flagShown(`--${name}`) ?? "A flag"} was given twice.`);
      if (eq !== -1) {
        flags.set(name, a.slice(eq + 1));
      } else if (booleans.has(name)) {
        flags.set(name, true);
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("--")) {
          flags.set(name, true);
        } else {
          flags.set(name, next);
          i++;
        }
      }
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      if (a === "-h") {
        flags.set("help", true);
        continue;
      }
      throw notAFlag(a, " Flags start with two dashes.");
    }
    words.push(a);
  }
  return { words, flags, rest };
}

/** The words before `--`: everything this CLI reads as its own. What follows is the engine's (kit serve, kit rollback). */
export function beforeEnd(argv: readonly string[]): readonly string[] {
  const end = argv.indexOf("--");
  return end === -1 ? argv : argv.slice(0, end);
}

/**
 * Whether a flag of this CLI's own (--json, --human) was asked for, read as parse() and bool() read it: `--name`, or
 * `--name=` with any value but false or 0. A value bool() refuses still counts, so its refusal comes in the form asked.
 */
export function asked(head: readonly string[], name: string): boolean {
  return head.some((a) => a === `--${name}` || (a.startsWith(`--${name}=`) && !["false", "0"].includes(a.slice(name.length + 3))));
}

/**
 * The words parse() would read from the words before `--` with these booleans, without refusing anything: every flag but
 * `booleans` takes the word after it as its value, as parse() takes it. `--gpu b200 check` reads as the command check
 * with --gpu b200, before the command (and so its own booleans) is known.
 */
export function wordsPast(head: readonly string[], booleans: ReadonlySet<string>): string[] {
  const words: string[] = [];
  for (let i = 0; i < head.length; i++) {
    const a = head[i]!;
    if (a.startsWith("--")) {
      const next = head[i + 1];
      if (!a.includes("=") && !booleans.has(a.slice(2)) && next !== undefined && !next.startsWith("--")) i++;
    } else if (a === "-" || !a.startsWith("-")) words.push(a);
  }
  return words;
}

export function str(p: Parsed, name: string): string | undefined {
  const v = p.flags.get(name);
  if (v === undefined) return undefined;
  if (v === true) throw usage(`--${name} needs a value.`);
  return v;
}

export function req(p: Parsed, name: string, what: string): string {
  const v = str(p, name);
  if (v === undefined || v === "") throw usage(`--${name} is required: ${what}.`);
  return v;
}

export function bool(p: Parsed, name: string): boolean {
  const v = p.flags.get(name);
  if (v === undefined) return false;
  if (v === true || v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  throw usage(`--${name} takes no value.`);
}

export function num(p: Parsed, name: string, min: number, max: number): number | undefined {
  const v = str(p, name);
  if (v === undefined) return undefined;
  if (!/^[0-9]+(\.[0-9]+)?$/.test(v)) throw usage(`--${name} must be a number.`);
  const n = Number(v);
  if (n < min || n > max) throw usage(`--${name} must be between ${min} and ${max}.`);
  return n;
}

/** Refuse flags the command does not read, so a typo never silently changes nothing. The hint names the ones it reads. */
export function only(p: Parsed, allowed: readonly string[]): void {
  const ok = new Set([...allowed, "json", "help"]);
  for (const name of p.flags.keys()) {
    if (!ok.has(name)) {
      const hint = allowed.length ? `Flags of this command: ${[...allowed, "json"].map((f) => `--${f}`).join(", ")}.` : "This command takes no flags but --json.";
      const shown = flagShown(`--${name}`);
      throw usage(shown === null ? "A flag given is not one this command reads." : `${shown} is not a flag of this command.`, hint);
    }
  }
}
