import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../auth/session.ts";
import { usage } from "../core/errors.ts";
import { nextStep, type Next } from "../core/output.ts";
import type { StepKit } from "./local.ts";
import { checkEnv } from "./step-check.ts";
import { checkTime, timeWords } from "./step-time.ts";

/**
 * `rightnow kit verify KIT --model DIR --beside http://127.0.0.1:PORT`: the kit's first look beside the server that the
 * person already runs. The kit's own check asks both. From here it gets the number of the port alone, so no other address
 * can ever be given to it, and the key of that server on its standard input: never in a word of a command, which every
 * user of a computer can read, and never under a name that the person chose, which could be one that starts programs.
 */
/** Open: a real kit was looked at so on a real card, in the good way and in every bad one. Closed, no command has this look. */
export const BESIDE_LOOK = { open: true };

const LOCAL = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/, NAME = /^[A-Z][A-Z0-9_]{0,63}$/, KEY = /^[\x20-\x7e]{1,4096}$/;

export interface Beside { port: number; key: string | null; key_from: string | null }

export function besideOf(url: string | undefined, keyFrom: string | undefined, whole: boolean, env: Env): Beside | null {
  if (url === undefined) {
    if (keyFrom !== undefined) throw usage("--key-from goes with --beside.", "Nothing was started.");
    return null;
  }
  if (whole) throw usage("--beside is a first look of its own, so it does not go with --whole.", "Nothing was started. Leave one of them out.");
  const port = Number(LOCAL.exec(url)?.[1] ?? 0);
  if (port < 1 || port > 65_535) throw usage("--beside takes a server on this computer, as http://127.0.0.1:8000.", "Nothing was started. Give exactly this form: 127.0.0.1, a port and nothing behind it.");
  if (keyFrom === undefined) return { port, key: null, key_from: null };
  // What was typed is never said back: somebody may have given the key itself in place of its name.
  if (!NAME.test(keyFrom)) throw usage("--key-from takes the name of a variable that holds the key, as MY_SERVER_KEY, and never the key itself.", "Nothing was started.");
  // The check gets a few variables of this shell by their names. The key is never among them.
  if (Object.hasOwn(checkEnv(env, ""), keyFrom)) throw usage(`The variable ${keyFrom} is one that the check itself reads, so it is no place for a key.`, "Nothing was started. Put the key in a variable of its own.");
  const key = env[keyFrom];
  if (key === undefined || key === "") throw usage(`The variable ${keyFrom} is not set in this shell.`, "Nothing was started. Set it to your server's key, then run this again.");
  if (!KEY.test(key)) throw usage(`What the variable ${keyFrom} holds is no key that a server takes: at most 4,096 plain letters on one line.`, "Nothing was started.");
  return { port, key, key_from: keyFrom };
}

/** Where the number of an asking that is open lies, beside the kit's results (core/asking.ts). */
export const BESIDE_ASKED = "step-beside-asked";

/** The words that the kit's check gets beside its usual ones, and what it reads first on its standard input. */
export const besideWords = (b: Beside): string[] => ["--beside", String(b.port), ...(b.key === null ? [] : ["--key"])];
export const besideInput = (b: Beside): string | null => (b.key === null ? null : `${b.key}\n`);

/**
 * The most requests that this look sends to the person's server, everything in it, as the kit's own signed check.json says
 * it (`how.beside`). The check counts them and stops there. A kit that the person's own Python calls has no such number
 * and no such look.
 */
export function besideLimit(check: unknown): number | null {
  const how = Object(Object(check).how) as Record<string, unknown>, n = Object.hasOwn(how, "beside") ? how.beside : null;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= 1_000_000 ? n : null;
}
export function besideMost(check: unknown): number {
  const n = besideLimit(check);
  if (n === null) throw usage("This kit has no look beside a server that already runs.", "Nothing was started. Leave --beside out: rightnow kit verify then compares it with the original.");
  return n;
}

/** The most memory that the kit's own server held (`how.kit_bytes`), or null where the kit cannot say it. The original's part does not count here: in this look it runs already. */
export function besideRoom(check: unknown): number | null {
  const n = (Object(Object(check).how) as Record<string, unknown>).kit_bytes;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/**
 * What the kit's own server needs beside theirs, in the question and in every answer. No kit says what the exact program
 * needs that its answers are held to afterwards, and that can be more. A kit that cannot say its server's part says what its
 * whole check held, with everything in it, and the check itself asks for that much then.
 */
export const besideNeeds = (kit: Pick<StepKit, "step">, own: number | null, on = ""): string | null => {
  const room = own ?? kit.step.check.memory_bytes;
  return room === null ? null : `The kit needs ${(Math.ceil(room / 1e8) / 10).toFixed(1)} GB${on}${own === null ? "" : ", and the program that checks its answers afterwards can need more"}`;
};

/** What the kit's check reads, as it lies in the kit whose files were just held to their signed list. */
export const checkFile = (kit: Pick<StepKit, "dir">): unknown => { try { return JSON.parse(readFileSync(join(kit.dir, "check.json"), "utf8")); } catch { return null; } };

/** Whether the kit's own check has settings with which the original is at its best: then it is started with them too. */
export const namesSettings = (kit: Pick<StepKit, "dir">): boolean => { const settings = Object(Object(checkFile(kit)).how).settings; return typeof settings === "object" && settings !== null; };

/**
 * Whether the check starts the original with settings that build programs of their own first, which takes a C compiler of
 * this machine: the kit's own papers say it by a member, whichever model and library it is for.
 */
export function needsCompiler(kit: Pick<StepKit, "dir">): boolean {
  const settings = Object(Object(Object(checkFile(kit)).how).settings), asks = (of: object, name: string): boolean => Object.hasOwn(of, name) && ![null, false].includes((of as Record<string, null>)[name]!);
  return asks(settings, "compile") || asks(Object(settings.load), "compile_parts");
}

/** The line for this look, with what the person has to fill in. It holds a yes only as the code of the question that was asked: that one comes first. */
export const besideNext = (dir: string, model: string | null, more: { url?: string; key_from?: string | null; second?: string; detach?: boolean; agreed?: string } = {}): Next =>
  nextStep(["kit", "verify"], { name: "dir", value: dir }, { model: model ?? "<model folder>", beside: more.url ?? "http://127.0.0.1:<port>", "key-from": more.key_from ?? undefined, second: more.second, detach: more.detach || undefined, agreed: more.agreed });

/** What an end of the check means in this look, where it is another thing than in the look beside the original. */
const SAYS: Readonly<Record<string, (port: number) => string>> = {
  faster_here: p => `faster than your server on port ${p}, and its answers held`,
  no_gain: p => `not surely faster than your server on port ${p}`,
  stock_failed: p => `your server on port ${p} did not answer, asked for a key, or does not answer as this model does. That says nothing about the kit`,
  candidate_failed: p => `the kit did not run to its end beside your server on port ${p}`,
  no_memory: p => `the GPU had too little room for the kit beside your server on port ${p}`,
};
export const besideSays = (word: string, port: number): string | null => (Object.hasOwn(SAYS, word) ? SAYS[word]!(port) : null);

/** What the person says yes to before their server is asked anything. `most`: besideMost. `own`: besideRoom. */
export function besideAsk(b: Beside, kit: Pick<StepKit, "step">, most: number, own: number | null = null): string {
  const { judged } = kit.step, needs = besideNeeds(kit, own), load = judged.load;
  return [
    `Compare the kit with the server on port ${b.port} of this computer?`,
    `That server gets ${most.toLocaleString("en-US")} made-up requests at the most, ${load === 1 ? "one at a time" : `up to ${load} at once`}, for about ${timeWords(checkTime(kit.step, true), "minutes")}. Whoever uses it then will feel it.`,
    `The kit's own server starts beside it, so both have to fit on the GPU${needs === null ? "" : `. ${needs}`}.`,
    "Only do this with a server that is yours. This address can also lead to another computer.",
    `No figure of this look is sent to RightNow.${b.key_from === null ? "" : ` The key in ${b.key_from} goes to that server alone.`}`,
  ].join("\n");
}
