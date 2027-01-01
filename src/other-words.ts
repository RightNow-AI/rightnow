import { RULES_PAGE } from "./ask-first.ts";
import { SHORT_RUN_ID, wordShown } from "./core/args.ts";
import { BILLING_URL } from "./core/codes.ts";
import { OPTIMIZATIONS_PAGE, PRICING_TEXT, SUPPORT_PAGE } from "./core/errors.ts";
import { nextStep, personsScreen, type Next } from "./core/output.ts";
import { DOCS_URL } from "./core/packages.ts";
import { ID } from "./kit/manifest.ts";
import { isModelId, modelOfLink } from "./machine/hf.ts";
import { programRoad } from "./own/road.ts";
import { endLending, lendingLines } from "./place.ts";
import { modelPath, namesFile, noModelThere, TAKES } from "./their-files.ts";

/**
 * Words that people type for something that has another name here, by what they mean. Spelling alone would point them
 * elsewhere (verify is near version, share is near shape), so this table
 * is read before the spelling is. Every line in it is one that can be copied and run. A word for which there is nothing
 * says that, and then the nearest thing. No word of it is a command (tests/entry-words.test.ts).
 */

/** A line to copy. RUN_ID, KIT_DIR, MODEL_DIR and ORG/NAME stand for what only the one who types can know. */
interface Line {
  /** What the line does, without a mark at its end. */
  says: string;
  /** The words behind rightnow. */
  run: string;
  /** The same for a coding agent, where a person's line is none for it. */
  agent?: string;
  /** Only where this release can lend a computer. */
  lends?: true;
  /** Only where a run can start from the person's own running program. */
  yours?: true;
  /** For a coding agent in place of that line: what it does cannot be taken back, and only the person decides it. */
  told?: string;
  /** It ends something, so it always takes the whole ID and never the word for the newest run. */
  ends?: true;
}
interface Meaning {
  words: readonly string[];
  /** Said first, where nothing here does what the word says. */
  none?: string;
  lines?: readonly Line[];
  page?: readonly [says: string, address: string];
  /** The last sentence. */
  last?: string;
  /** error.data.did_you_mean: the one command that is meant. */
  command?: string;
  /** What an agent reads, where the lines above do not say it as it needs it. */
  hint?: string;
  /** The step that is safe to take as it stands: it reads, or it shows what it would do. */
  next?: { words: readonly string[]; run?: true; flags?: Readonly<Record<string, string | true>> };
}

const MEANT = "Did you mean";
const LIST = { words: ["runs"] } as const;
/** A line about lending this computer, or none in a release without that road. */
const lent = (of: "lend" | "end" | "pause" | "go"): Line[] => { const line = lendingLines()?.[of]; return line ? [{ ...line, lends: true }] : []; };
const command = (words: readonly string[], run: string, next = false): Meaning => ({ words, lines: [{ says: MEANT, run }], command: run, ...(next ? { next: { words: run.split(" ") } } : {}) });

/** What is open to someone who came with a part of a model or with a file. */
const PARTS: readonly Line[] = [
  { says: "From your own running program, in its folder", run: "program --new original.py", yours: true },
  { says: "Whether a run of a public model can start", run: "check ORG/NAME --gpu KIND" },
];

const MEANINGS: readonly Meaning[] = [
  // The account.
  command(["auth", "signin", "sign-in", "signup", "sign-up", "register", "authenticate"], "login", true),
  command(["signout", "sign-out", "logoff"], "logout"),
  command(["account", "me", "user", "org", "team"], "whoami", true),
  { words: ["profiles", "context", "contexts"], lines: [{ says: "Try", run: "profile --help" }] },
  { words: ["config", "workspace", "workspaces"], lines: [{ says: "Try", run: "whoami --help" }] },
  { words: ["key", "keys", "token", "tokens", "api-key", "apikey", "secret", "secrets"],
    lines: [{ says: "The key for a server is made on the run's Kit page. Open the run", run: "run RUN_ID --open", agent: "run RUN_ID" }], next: LIST },

  // An order.
  command(["look", "gpu", "gpus", "hardware", "chips", "offer", "today"], "catalog", true),
  { words: ["price", "prices", "pricing", "cost", "costs", "quote", "estimate", "fee", "fees"], command: "check",
    lines: [{ says: "What a run costs at most", run: "check ORG/NAME --gpu KIND" }], page: ["The public price page", PRICING_TEXT],
    hint: `It says what a run costs at most. The public price page: ${PRICING_TEXT}` },
  { words: ["start", "order", "buy", "new", "create", "begin", "launch", "model", "make", "faster", "speedup", "accelerate", "tune", "compile"], command: "optimize",
    lines: [{ says: "Order a run for a model", run: "optimize ORG/NAME --gpu KIND" }],
    hint: "First `rightnow check ORG/NAME --gpu KIND` says whether it can start and what it costs at most. Only the person presses Start, in the browser." },
  // One kernel, or one part of a model: no run takes it alone, so optimize is not what they mean.
  { words: ["kernel", "kernels", "operator", "operators", "layer", "layers"], none: TAKES, lines: PARTS },
  { words: ["adapter", "adapters", "lora"], none: "A run takes a whole model. Merge the adapter into its model first.", lines: PARTS },
  { words: ["demo", "trial", "try", "example", "examples"], none: "There is no demo run.", command: "check",
    lines: [{ says: "A check starts nothing and says what a run costs at most", run: "check ORG/NAME --gpu KIND" }] },
  { words: ["train", "training", "finetune", "fine-tune"], none: "RightNow trains no model.", command: "optimize",
    lines: [{ says: "Order a run that makes a trained one faster", run: "optimize ORG/NAME --gpu KIND" }] },

  // A run.
  command(["ls", "list", "status", "ps", "history", "job", "jobs", "queue"], "runs", true),
  command(["waitlist", "waiting"], "place", true),
  { words: ["show", "result", "results", "gain"], command: "run", lines: [{ says: "Where a run stands, and its result", run: "run RUN_ID" }], next: { words: ["run"], run: true } },
  { words: ["watch", "wait", "progress"], command: "run", lines: [{ says: "Follow a run to its end", run: "run RUN_ID --watch", agent: "run RUN_ID --wait --until done" }],
    next: { words: ["run"], run: true, flags: { wait: true, until: "done" } } },
  { words: ["follow", "tail", "stream"], command: "logs", lines: [{ says: "What a run does now", run: "logs RUN_ID --follow" }], next: { words: ["logs"], run: true } },
  { words: ["open", "web", "browser", "dashboard", "console", "ui"], command: "run",
    lines: [{ says: "A run's page in your browser", run: "run RUN_ID --open", agent: "run RUN_ID" }], page: ["All your runs", OPTIMIZATIONS_PAGE],
    hint: `A run's page is data.run_url of \`rightnow run RUN_ID\`. The page of all runs: ${OPTIMIZATIONS_PAGE}`, next: LIST },
  // Two commands end a run, each at its own time, so neither is named alone.
  { words: ["cancel", "abort", "kill", "end", "terminate"],
    lines: [{ says: "Before payment, this takes a run back", run: "withdraw RUN_ID", ends: true }, { says: "Later, this names the page where you end it", run: "stop RUN_ID", ends: true }],
    hint: "Before payment, `rightnow withdraw RUN_ID` takes a run back. Later, `rightnow stop RUN_ID` names the page where the person ends it." },
  { words: ["delete", "remove", "rm", "destroy"], none: "Nothing here deletes a run. A kit is a folder, which you delete yourself.",
    lines: [{ says: "Before payment, this takes a run back", run: "withdraw RUN_ID", ends: true }, { says: "Later, this names the page where you end it", run: "stop RUN_ID", ends: true }] },
  { words: ["pause"], none: "A run has no pause.", lines: lent("pause") },
  { words: ["resume", "continue"], command: "run",
    lines: [{ says: "Follow a run again", run: "run RUN_ID --watch", agent: "run RUN_ID --wait --until done" }, ...lent("go")], next: { words: ["run"], run: true } },
  { words: ["lend", "rent"], lines: lent("lend"), command: "connect" },
  { words: ["share"], lines: [{ says: "A run's page, for the people of your workspace", run: "run RUN_ID --open", agent: "run RUN_ID" }, ...lent("lend")], next: LIST },
  // A computer that is given for a time: where the commands run, and that the job outlasts the run.
  { words: ["slurm", "sbatch", "srun", "salloc", "pbs", "qsub", "cluster", "hpc", "scheduler"],
    none: "A run stays inside one job on the computer with the GPU, not on a login node.",
    lines: [{ says: "In a job with the GPU and internet access, see whether a run can start", run: "check ORG/NAME --gpu here" },
      ...(lendingLines() ? [{ says: "Lend the GPU in that job, for no more hours than it still has", run: "connect", lends: true as const }] : [])],
    last: "The job has to last longer than the run.\nA run that needs longer ends without a kit, and what it used is charged.",
    hint: `Run every command for the GPU inside one job on the computer that has it, with internet access, never on the login node. \`rightnow check ORG/NAME --gpu here\` says whether a run can start, and data.card_hours.longest how many hours it can take. The job has to last longer than that.${lendingLines() ? ` Lend it with \`rightnow ${lendingLines()!.lend.run} --until TIME\`, where TIME is the job's end.` : ""} A run that needs longer ends without a kit, and what it used is charged.`,
    next: { words: ["doctor"] } },
  // Near in spelling to the command that lends this computer, and they want the end of that.
  { words: ["disconnect", "unlend", "unshare", "release"], lines: lent("end") },

  // A kit. No list of them alone: they stand in the list of the runs that made them.
  { words: ["kits"], command: "runs", lines: [{ says: "Your runs, each with its kit", run: "runs" }], next: LIST },
  { words: ["pull", "download", "fetch", "get"], command: "kit pull", lines: [{ says: "Download the kit of a finished run", run: "kit pull RUN_ID" }], next: { words: ["kit", "pull"], run: true, flags: { "no-send": true } } },
  { words: ["serve", "host", "up"], command: "kit serve", lines: [{ says: "Serve a kit that is on this computer", run: "kit serve KIT_DIR --model MODEL_DIR" }, { says: "Make the kit of a finished run ready to serve", run: "deploy RUN_ID" }] },
  { words: ["verify", "validate", "prove"], command: "kit verify", lines: [{ says: "Verify a kit on your GPUs", run: "kit verify KIT_DIR --model MODEL_DIR" }] },

  // This computer and its coding agents.
  { words: ["agent", "agents", "skill", "skills", "plugin", "extension", "claude", "cursor", "codex", "copilot", "vscode", "init", "install", "onboard"], command: "setup",
    lines: [{ says: "Set up the coding agents on this computer", run: "setup" }], next: { words: ["setup", "agent"], flags: { "dry-run": true } } },
  { words: ["prompt", "tutorial", "quickstart", "getting-started", "how"], command: "guide", lines: [{ says: "The whole way, for you or your coding agent", run: "guide" }], next: { words: ["guide"] } },
  command(["info", "system", "health", "diagnose"], "doctor", true),
  command(["benchmark", "benchmarks", "measure", "perf", "speed", "latency"], "bench"),
  { words: ["env", "environment", "variables", "vars", "settings"], lines: [{ says: "What you can set in your shell", run: "help environment" }] },
  command(["changes", "releases", "release-notes", "whatsnew", "news"], "changelog", true),
  { words: ["self-uninstall", "leave", "offboard"], lines: [{ says: MEANT, run: "uninstall" }], command: "uninstall", next: { words: ["uninstall"], flags: { "dry-run": true } } },

  // Pages.
  { words: ["refund", "refunds", "money", "money back", "money-back", "moneyback"], page: ["What a run may charge and what comes back", RULES_PAGE] },
  { words: ["invoice", "invoices", "receipt", "receipts", "bill", "bills", "billing", "balance", "credit", "credits", "wallet", "topup", "top-up", "top", "add-funds", "funds", "pay", "payment", "payments"],
    page: ["Balance, payments and invoices are in the console, under Settings, Billing", BILLING_URL],
    hint: `The balance, the payments and the invoices are in the console, under Settings, Billing: ${BILLING_URL}` },
  { words: ["usage"], lines: [{ says: "How to use one command", run: "COMMAND --help" }], page: ["What your runs were charged", BILLING_URL] },
  { words: ["terms", "license", "legal"], page: ["The terms of a run", RULES_PAGE] },
  { words: ["docs", "doc", "documentation", "manual", "man", "faq"], lines: [{ says: "All help in one text", run: "help all" }], page: ["The documentation", DOCS_URL] },
  { words: ["support", "contact", "feedback", "bug", "issue"], lines: [{ says: "A text about this computer that you read first and then send yourself", run: "doctor --report" }], page: ["Write to RightNow", SUPPORT_PAGE] },
];

/** Every word of the table, for its test. */
export const OTHER_WORDS: readonly string[] = [...MEANINGS.flatMap(m => m.words), "self-update"];

export interface OtherWord {
  /** What a person reads. */
  person: string;
  /** error.data.did_you_mean. */
  command?: string;
  hint?: string;
  next?: Next[];
}

/** The widest line that emitError prints two spaces in. */
const WIDE = 78;

const modelIn = (given: string | undefined): string | undefined => given === undefined ? undefined : isModelId(given) ? given : modelOfLink(given)?.model;
/** A file behind a word for an order: optimize takes a model's name, so it is not what they mean. */
const behind = (named: Pick<Meaning, "command" | "lines">, given: string | undefined): boolean =>
  given !== undefined && modelIn(given) === undefined && (named.command === "optimize" || named.lines === PARTS) && (modelPath(given, false) !== null || namesFile(given));
/** Whether the answer to these words can name the road of a person's own program. Then RightNow's word for it is asked first (main.ts). */
export function namesYours(word: string, given: string | undefined): boolean {
  const named = ["optimize", "check", "prepare"].includes(word) ? { command: "optimize" } : MEANINGS.find(m => m.words.includes(word));
  return named !== undefined && (behind(named, given) || ("lines" in named && !!named.lines?.some(l => l.yours)));
}

/**
 * What a word means here, or undefined where the table has nothing for it. `given` is the word behind it: a run's ID or a
 * model that was typed already stands in the line, and where it reads as neither, no other run is named in its place. `own` says that a person sits at their own terminal, where the newest run
 * may be named by its word for a download too. `show` writes a line as this copy of the program is started.
 */
export function otherWord(word: string, given: string | undefined, own: boolean, show: (line: string) => string): OtherWord | undefined {
  if (word === "self-update") {
    return { command: "upgrade", person: `Update this copy of the program:\n${show("rightnow upgrade")}\nrightnow update takes a newer kit.`,
      hint: "It updates this copy of the program. `rightnow update` takes a newer kit." };
  }
  const named = MEANINGS.find(m => m.words.includes(word));
  if (!named) return undefined;
  const model = modelIn(given), file = behind(named, given) ? noModelThere(given!) : null;
  const found: Meaning = file === null ? named : { words: named.words, none: [...(named.none && named.none !== TAKES ? [named.none] : []), file, TAKES].join("\n"), lines: PARTS };
  const lines = (found.lines ?? []).filter(l => (l.lends !== true || endLending() !== null) && (l.yours !== true || programRoad() !== null));
  // A release that cannot lend a computer has nothing for a word that means just that.
  if (found.lines && !lines.length && !found.page && !found.none) return undefined;
  const id = given !== undefined && wordShown(given) !== null && (ID.test(given) || SHORT_RUN_ID.test(given)) ? given : undefined;
  const filled = (l: Line): string => {
    const reads = /^(?:run|logs) /.test(l.run);
    return l.run.replace("RUN_ID", id ?? (given === undefined && !l.ends && (reads || own) ? "last" : "RUN_ID")).replace("ORG/NAME", model ?? "ORG/NAME");
  };
  const beside = (says: string, what: string): string =>
    personsScreen() ? `${says}:\n  ${what}` : says === "Try" ? `Try ${what}` : says.length + 2 + what.length <= WIDE ? `${says}: ${what}` : `${says}:\n${what}`;
  const person = [
    ...(found.none ? [found.none] : []),
    ...lines.map(l => beside(l.says, show("rightnow " + filled(l)))),
    ...(found.page ? [beside(...found.page)] : []),
    ...(found.last ? [found.last] : []),
  ].join("\n");
  const plain = lines.length === 1 && [MEANT, "Try"].includes(lines[0]!.says);
  const hint = found.hint ?? (plain ? undefined : [
    ...(found.none ? [found.none.replaceAll("\n", " ")] : []),
    ...lines.filter(l => !l.told).map(l => `${l.says}: \`rightnow ${l.agent ?? l.run}\`.`),
    ...lines.flatMap(l => l.told ?? []),
    ...(found.page ? [`${found.page[0]}: ${found.page[1]}`] : []),
    ...(found.last ? [found.last] : []),
  ].join(" "));
  const step = found.next;
  const next = step === undefined ? undefined : step.run !== true ? nextStep(step.words, null, step.flags)
    : id === undefined ? nextStep(LIST.words, null) : nextStep(step.words, { name: "id", value: id }, step.flags);
  return { person, ...(found.command === undefined ? {} : { command: found.command }), ...(hint === undefined ? {} : { hint }), ...(next === undefined ? {} : { next: [next] }) };
}
