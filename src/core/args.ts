import { usage } from "./errors.ts";

/** Parsed command line: the command words, the flags, and the rest after `--`. */
export interface Parsed {
  words: string[];
  flags: Map<string, string | true>;
  rest: string[];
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
      if (!/^[a-z][a-z0-9-]*$/.test(name)) throw usage(`"${a}" is not a flag this command reads.`);
      if (flags.has(name)) throw usage(`--${name} was given twice.`);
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
      throw usage(`"${a}" is not a flag this command reads. Flags start with two dashes.`);
    }
    words.push(a);
  }
  return { words, flags, rest };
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
      throw usage(`--${name} is not a flag of this command.`, hint);
    }
  }
}
