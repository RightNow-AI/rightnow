import { apiBase, askedS, isLoopback, pauseAfter, spreadMs, watchReads } from "./api/client.ts";
import { startOpener, openerArgv, browserHere } from "./auth/browser.ts";
import { store } from "./auth/store.ts";
import { HERE_SENDS } from "./ask-first.ts";
import { typedSlug } from "./core/workspace-words.ts";
import { hasMemory, hasNo, specificFit, type CheckedRow } from "./checked.ts";
import { bool, nearest, parse, str, type Parsed } from "./core/args.ts";
import { CliError, MissingStep, runPage, SIGNED_OUT, usage } from "./core/errors.ts";
import { besideRenewal } from "./renew.ts";
import { FETCHES_MODEL, TEST_DATA } from "./core/human.ts";
import { type KitLastStart, lastStartRow, lastStartWords, withoutLastStart } from "./core/last-start.ts";
import { AGAIN_SOON, hoursRow, kitLengths, lendLonger, lentPressSay, lentShortSay, type CardHours, type LentShort, type Reads } from "./core/own-takes.ts";
import { monoOf, realClock, shortTime } from "./core/clock.ts";
import { openingWatch, passing } from "./logs/logs.ts";
import { beside, liveLine } from "./core/live.ts";
import { BREAKS, kitMadeFor, NO_KIT_LINES, usd } from "./core/money.ts";
import { paysAtStart, type PaysAtStart } from "./pay-ways.ts";
import { checkedLines, fitHint, narrowed, nextLine, nextStep, ownLine, scopedLine, shellQuote, unreadSignIn, type Io, type Next, type Result } from "./core/output.ts";
import { LENT_ELSE, linesThere } from "./core/packages.ts";
import { cutWords, type RunLive } from "./run-live.ts";
import { onBalance, type Withheld } from "./money-back.ts";
import { colourOn, dimLine, marks, paintLines } from "./core/style.ts";
import { linesAgain } from "./models/road.ts";
import { COPY_ENDED, COPY_QUESTION, copyFlags, copyIsGone, copyOffered, copyPair, recordCopy, recordCopyStep, type MeasuredCopy } from "./converted-copy.ts";
import { answeredYes, questionLine, quietEnter, quietKeys } from "./core/yes.ts";
import { LEVEL_ASK, levelAnswer, levelRow, levelRows, LEVEL_TYPE, levelTyped, ULTRA_COST, ULTRA_LOAD, ULTRA_MS, type LevelChoice, type Longer } from "./level.ts";
import { goalWords, reachedRows, type Goal, type Reached } from "./focus.ts";
import { INTERACTIVE } from "./interactive.ts";
import { modelOfLink } from "./machine/hf.ts";
import { hubNameLine, sameModel } from "./model-check.ts";
import { closedToday, ownNeeds, rootCanLend, sharedGpuFile, systemHeld, systemHere, type Place } from "./own/able.ts";
import { atLoad, callLoad, measuredLoad } from "./core/load.ts";
import { cutTimes, HOLDS_ON_SAYS, timesFast } from "./core/times.ts";
import { resolvedRevision } from "./core/read-workspace.ts";
import { foldersOpen, ownCommand, ownPythonToday, ownRefusesToday } from "./own/road.ts";
import { gpuNamed } from "./kit/pull.ts";
import { ID } from "./kit/manifest.ts";
import { kitAfter, kitStep, sameDownload } from "./kit-after.ts";
import { gpusToLend, lending, marked, moving, notLent, PAGE_STANDS, SAYS, together, told, type Lend, type Lending, type Shared } from "./lend-here.ts";
import { kitInputsSaid, type KitInput } from "./kit-inputs.ts";
import { allWorking, NONE_FREE, readGpus, typeOf } from "./machine/doctor.ts";
import { writesNoText } from "./no-target.ts";
import { examSays } from "./original-settings.ts";
import { chooseGpus, gpuForm, ownRoadHere, placeSwitches, rootFirst, typedSpot, type Spot } from "./place.ts";
import { cardFacts, type CardFacts } from "./prepared.ts";
import { asksThere, FILES_FIRST, systemShut, PATH_THERE, runThere, typedThere, type There } from "./ssh-there.ts";
import { namesMore } from "./own-sizes.ts";
import { cardSays, halfSays, type CardWord, type HalfWord } from "./shared-card.ts";
import { measuredCallSays, type AgentGain, type AgentWork } from "./run-agent.ts";
import { timeWords, whyPairs, whySay } from "./run-why.ts";
import { saysSeveral, sizesShown, type SizesSaid } from "./sizes.ts";
import { licenceNoteSay, type LicenceNote } from "./signature.ts";
import { endedSay, endedWhy, OPENING_PAGE, openingSay, PAGE_OPENED, PAYMENT_PAGE, WORKS_SAY, type EndedWhy } from "./start-return.ts";
import { changedSay, type Changed } from "./start-review.ts";
import { answersFor, answersHeldSay, answersIn, answersName, type AnswerRule, type AnswersHeld, type AnswersOffer } from "./answers.ts";
import { gpuName, targetOf, targetSaidWords, targetWords, type Target, type TargetSaid } from "./one-job.ts";
import { copyParsed, editorTerminal, personHere, sendsHere } from "./profiles/profiles.ts";
import { activeProfile, typedProfile } from "./profiles/context.ts";

/**
 * One command for a person at their own terminal: `rightnow optimize MODEL --gpu KIND` signs in if that is missing, checks the
 * model, shows one short card, asks once, opens the Start page and then follows the run. A coding agent never comes here:
 * it takes each step by itself, with the lines that this walks through on the person's behalf.
 *
 * Nothing is decided here. Every step is the command's own (its checks, its digests, its refusals), run in this process in
 * the order that its answer names, and the person still presses Start in the browser.
 */
export interface PersonDeps {
  /** One of this CLI's own commands, by its words. */
  run(argv: readonly string[], io: Io): Promise<Result>;
  /** Reads the typed line before anything is asked of RightNow, and throws its usage error. */
  typed?(p: Parsed): void;
  person?: boolean; env?: Record<string, string | undefined>;
  /** Whether a person sits here themselves, with no agent's program above this one (profiles.ts personHere). Asked before anything starts on this computer. A test says it. */
  here?: boolean;
  /** The road that lends this very computer in this window (lend-here.ts). Left out: this release has none. */
  lend?: Lend;
  /** Tests alone: how long the Start page is asked once more. */
  page_ms?: number;
  /** Where no run starts on this system: the question for the computer that has the GPU (ssh-there.ts). Left out: nobody is asked. */
  there?: There;
  /** Tests alone: what this computer is. */
  system?: Place;
  /** What a run on this very computer still lacks here, in rightnow connect's own words. */
  lacks?: typeof lacksHere;
  /** The GPUs that a run on so many of them takes here, as --gpus names them. */
  few?: typeof gpusToLend;
  /** A question that only y or yes says yes to. */
  sure?: (question: string, signal?: AbortSignal) => Promise<boolean | null>;
  /** Whether the kit of a run is for a GPU like the one in this computer. */
  fits?: (r: Result) => Promise<boolean>;
  /** An answer in words. Nothing: no keyboard is there. */
  line?: (question: string, signal?: AbortSignal) => Promise<string | null | undefined>;
  ask?: (question: string, signal?: AbortSignal) => Promise<boolean | null>; open?: (url: string) => boolean; now?: () => number; pause?: (ms: number, signal?: AbortSignal) => Promise<void>; /** Between two looks for a run that was started elsewhere, `ms` long. */ minute?: (signal: AbortSignal, ms: number) => Promise<void>;
  /** The Start page that this sign-in prepared last, kept beside it. */
  keep?: { read(): Kept | null; write(k: Kept | null): void };
}
export const START_PAGE = /^https:\/\/www\.rightnowai\.co\/dashboard\/[A-Za-z0-9_\/-]{1,200}\?[A-Za-z0-9%&=._~+:,@-]{0,900}#start_ref=[0-9a-f]{32}(?:&yours=[0-9a-f]{32}\.[0-9a-f]{64})?$/;
/** The same page of a RightNow on this very machine, for a test. Never opened by itself. */
const LOCAL_PAGE = /^http:\/\/127\.0\.0\.1:\d{1,5}\/dashboard\/[A-Za-z0-9_\/-]{1,200}\?[A-Za-z0-9%&=._~+:,@-]{0,900}#start_ref=[0-9a-f]{32}(?:&yours=[0-9a-f]{32}\.[0-9a-f]{64})?$/;
/** `files=own` before the # and the digest of their own files behind it stand together or not at all. */
const withFiles = (page: RegExp): RegExp => { const one = page.source.slice(1, -1); return new RegExp(`^(?:(?![^#]*[?&]files=)${one}|(?=[^#]*[?&]files=own[&#])(?![^#]*[?&]files=(?!own[&#]))${one.replace("#", "#files=[0-9a-f]{64}&")})$`); };
const FOLDER_PAGE = withFiles(START_PAGE), LOCAL_FOLDER_PAGE = withFiles(LOCAL_PAGE);
/** RightNow's own page, whatever address this command asks. */
export const startPage = (): RegExp => foldersOpen() ? FOLDER_PAGE : START_PAGE;
export const pageOf = (env: Record<string, string | undefined>): RegExp => { try { return isLoopback(new URL(apiBase(env)).hostname) ? foldersOpen() ? LOCAL_FOLDER_PAGE : LOCAL_PAGE : startPage(); } catch { return startPage(); } };
/** A Start page that nobody pressed yet: whoever closed it and runs the same line again gets that very page, never a second one. */
export interface Kept { key: string; link: string; wait: Next; until_ms: number }
/**
 * A kept page as it was written, or null for anything else: a file on a disk is never taken at its word. Its wait is this
 * very command's own look at a Start and nothing more, so no line in that file can make this CLI do another thing. Its first
 * word is how this program was called that time, a full path where it is not on the PATH. It is never run: the step is.
 */
export function keptPage(x: unknown, page: RegExp = startPage()): Kept | null {
  const k = x as Kept | null, argv = (k?.wait as Next | undefined)?.argv;
  return k !== null && typeof k === "object" && typeof k.key === "string" && typeof k.link === "string" && page.test(k.link) && typeof k.until_ms === "number" &&
    Array.isArray(argv) && argv.length <= 40 && argv.every((w, i) => typeof w === "string" && w.length <= (i === 0 ? 4096 : 300)) && argv[1] === "optimize" &&
    argv.includes("--wait") && argv.includes("--start-attempt") && !argv.includes("--start-only") ? k : null;
}
/** The place beside the sign-in. A disk that takes no file costs the way back to the page, never the order. */
export const keepOnDisk = (env: Record<string, string | undefined> = process.env, page = pageOf(env)): NonNullable<PersonDeps["keep"]> => ({
  read() { try { return keptPage(store.readStart(env), page); } catch { return null; } },
  write(k) { try { store.writeStart(k, env); } catch { /* the page is on the screen */ } },
});
/**
 * The words that bring its person back to a kept page: the line that they typed, which checks the same order again and finds
 * that page. A file is not taken at its word here either: it is of this sign-in's workspace, names a model and options of
 * this command, and none of the options that take a step for somebody. Null: nothing is kept that still holds, or it is something else.
 */
export function keptWords(k: Kept | null, workspace: string, now: number): { model: string; argv: string[]; review?: true } | null {
  let words: unknown;
  try { words = JSON.parse(k?.key ?? "null"); } catch { return null; }
  if (k === null || k.until_ms <= now || !Array.isArray(words) || words.length > 40 || !words.every((w): w is string => typeof w === "string" && /^[\x20-\x7e]{1,300}$/.test(w))) return null;
  const [id, model = "", ...typed] = words;
  const excluded = [...STEPS, "workspace", "profile"];
  if (id !== workspace || !/^[A-Za-z0-9][\w.-]{0,95}\/[A-Za-z0-9][\w.-]{0,95}$/.test(model) || typed.some(w => w.startsWith("--") && excluded.includes(w.slice(2).split("=")[0]!))) return null;
  // A saved page from before places were explicit was for RightNow's GPUs.
  // Recheck locally instead of opening it as a run on this computer.
  if (!samePagePlace(k.link, { kind: typed.includes("--personal") ? "personal" : "production", runs_on: typed.includes("--ours") ? "ours" : "theirs" }))
    return { model, argv: ["check", model, ...typed, "--dry-run"], review: true };
  return { model, argv: ["optimize", model, ...typed] };
}
function samePagePlace(link: string, spot: Spot): boolean {
  try {
    const query = new URL(link).searchParams;
    return query.getAll("kind").length === 1 && query.get("kind") === spot.kind &&
      query.getAll("runs_on").length === 1 && query.get("runs_on") === spot.runs_on;
  } catch { return false; }
}
/** What belongs to an agent's own steps, or to an order without the page. With one of these the command stays as it is. */
const STEPS = ["check-sha256", "start-sha256", "start-only", "prepared", "start-attempt", "wait", "timeout", "payment-shown", "until", "workspace-id"];
/**
 * The same guard as for a check (remote.ts): only the browser takes a Start and a payment. What starts something on their own
 * computer, the lending of it and a kit, asks the stricter one besides, which looks at the programs above this one too
 * (profiles.ts personHere).
 */
export const forPerson = (p: Parsed, io: Io, d: Pick<PersonDeps, "person" | "env">): boolean =>
  p.words[1] !== undefined && !STEPS.some(f => p.flags.has(f)) && !(d.env ?? process.env).RIGHTNOW_TOKEN && (d.person ?? sendsHere(io, d.env ?? process.env));

/** One GPU is what nearly everybody means, and the card says it before anything is asked. */
const meansOne = (p: Parsed): boolean => { const gpu = p.flags.get("gpu"); return !p.flags.has("count") && typeof gpu === "string" && !/[:,]/.test(gpu) && gpu !== "here"; };
export function asPerson(p: Parsed): Parsed {
  const flags = placeSwitches(p);
  if (meansOne(p)) flags.set("count", "1");
  return copyParsed(p, { flags });
}

/** The options of an order that name a file of this computer. */
const FILES = ["call", "models", "yours-today", "from-brief"];
/** Their line for the computer that has the GPU, with the workspace of the sign-in that they chose here: its name is known here alone. */
function lineThere(p: Parsed, files: readonly string[]): Next {
  const profile = activeProfile(), typed = [...p.flags].filter(([k]) => !["json", "human", "profile"].includes(k));
  return nextStep(["optimize"], { name: "model", value: p.flags.has("made-from") ? PATH_THERE : p.words[1]!.trim() },
    { ...(profile && !p.flags.has("workspace") && { workspace: profile.workspace }), ...Object.fromEntries(typed), ...Object.fromEntries(files.map(k => [k, PATH_THERE])) });
}
/**
 * No run starts on this system, whatever GPU is in it: before a sign-in and before anything is read, a person is asked for the
 * name of the computer that has the GPU, and their line goes on there. Null: a run can start on this one, as far as its system goes.
 */
async function orderThere(p: Parsed, io: Io, env: Record<string, string | undefined>, d: There, system = systemHere()): Promise<Result | null> {
  const shut = closedToday(system);
  if (!shut || !systemShut(shut.reason) || !asksThere(io, env)) return null;
  const files = FILES.filter(k => p.flags.has(k)), local = files.length > 0 || p.flags.has("made-from"), line = lineThere(p, files);
  const went = local ? null : await runThere("optimize", line, io, env, d);
  return went ?? { command: "optimize", data: { started: false, this_computer: { open: false, reason: shut.reason, says: shut.says.join(" ") } }, exit: "refused",
    text: [marked(marks(env).going, shut.says[0]!), ...(local ? [told("Nothing was ordered."), told(FILES_FIRST)] : [told(SAYS.another)]), "", ...typedThere(line)].join("\n") };
}

/** What rightnow connect says of this computer after the yes, seen before it: what it refuses it for, or what the Python here lacks. A look that fails says nothing: connect looks again. */
async function lacksHere(env: Record<string, string | undefined>, say: (line: string) => void): Promise<readonly string[]> {
  try {
    const gpu = (await readGpus()).gpu, maker = gpu?.vendor ?? null;
    if (!gpu) return [];
    const [refuses, python] = await Promise.all([ownRefusesToday(env, gpu, { starts: true }), ownPythonToday(env, say, { maker, target: typeOf(gpu), quick: true })]);
    return [...refuses, ...(python ? [python] : [])].map(x => x.says);
  } catch { return []; }
}
/** A line far away: this window goes with its connection. Inside tmux or screen it does not. */
const farAway = (env: Record<string, string | undefined>): boolean => ["SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY"].some(k => !!env[k]) && !env.TMUX && !env.STY;
const ROOT_NEXT = "Nothing was lent or ordered. Try the same line as an ordinary user.";
/** The reasons that a person can take away on this computer, with the step in the same words that name it. */
const MENDED = ["no_compiler", "driver", "driver_unnamed", "system_release", "disk", "long_path"], MEND_NEXT = "Nothing was lent or ordered. After that, type the same line again.";
const FAR = "If SSH disconnects, this window closes. Run inside tmux to keep it open.";
/** Where no browser can open, the link is for another computer. */
const THERE_OPENS = "Open this link on your own computer:";

const DAY = 86_400_000;
/** Once Start was pressed for a run, the computer that was chosen on the page hears of it within some seconds. */
const TAKES_MS = 90_000;
/** How long the Start page is asked once more whose Start it was. It answers at once where it knows. */
const PAGE_MS = 5_000;
const STILL_THERE = `Stopped waiting. ${PAGE_STANDS}`;
/** The page opens by itself only where this computer has a browser, and only one of ours. */
const openStart = (url: string, env: Record<string, string | undefined>): boolean => {
  if (!startPage().test(url) || browserHere(env) !== "open") return false;
  startOpener(openerArgv(url));
  return true;
};

interface Way { where: string; open?: boolean; at_most_cents?: number | null; /** The same run for a person's own use, where RightNow says it beside a company's total. */ personal_at_most_cents?: number; why?: string; /** Closed for the disk alone. */ disk?: unknown }
interface Checked { /** Where the finished kit starts for the last time (core/last-start.ts). */ last_start?: KitLastStart; model_revision?: string; requested_revision?: string; /** For how many hours a run needs their GPUs, by RightNow's own word. */ card_hours?: CardHours; /** Their computer is lent already, and for less time than that. */ lent_too_short?: LentShort; /** What the model takes in, where it writes no text. */ reads?: Reads[]; /** Its licence limits business use, beside a company's run. No page asks for it, so it is said here. */ licence_note?: LicenceNote; kit_covers?: string; open_page?: { link: string; says: string }; focus?: { goals: Goal[] }; sizes?: SizesSaid; measured_says?: string; /** This run on their own GPUs takes sizes. */ own_sizes_most?: number; shared_card?: CardWord; half_precision?: HalfWord; /** This computer has more GPUs than were asked about, and nobody named a number. */ gpus_here?: { here: number; asked: number }; answers?: AnswersOffer; wish?: AnswerRule; places?: Way[]; model: string; gpu: string; count: number; at_most_cents?: number | null; compiled_kit_included?: boolean; no_kit?: boolean; kit_payment?: string; answers_with?: string; no_token_target?: boolean; open_order_id?: string | null; before_start?: string; start_open?: boolean; start_pending?: { expires_utc?: string; waiting_for?: string; opened_at?: string }; earlier?: { kit?: "ready"; says: string };
  start_unconfirmed?: boolean;
  /** How long our agent may work, where that is not the default, with its time where nothing else here says it. */
  level?: Longer; level_hours?: CardHours;
  /** The levels of this very order, where nobody has chosen one yet. */
  levels?: LevelChoice;
  /** Whose GPUs were asked about. The total is that place's own. */
  runs_on?: Spot["runs_on"];
  checked?: CheckedRow[];
  pays_at_start?: PaysAtStart;
  lent_press_by?: string;
  candidates?: { gpu_kind: string; gpu_count: number; fit?: { verdict?: string }; room?: { word?: string; at_once?: number } ; places?: Way[]; target_said?: TargetSaid }[]; target?: Target | null;
  /** Without a target: how many requests their server usually has open at once (usualLoad). */
  usual?: number;
  /** This very window lends the computer to the run. */
  lends_here?: boolean;
  /** The run is for its person's own use. Not there: nobody said whose it is. */
  personal?: boolean;
  /** Why no run can happen on this very computer, and what a run here still lacks. Both in rightnow connect's words. */
  this_computer?: { reason: string; says: string }; lacks?: readonly string[];
  /** The names in RightNow's list that are near the one that was typed, or the listed name that it stood for. */
  gpu_near?: string[]; gpu_says?: string }
/** A company as this person knows it: the name that they or a colleague typed, if it is a plain one, else its address. */
const company = (w: { name?: unknown; slug?: string }): string => typeof w.name === "string" && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'()+-]{0,59}$/u.test(w.name) ? w.name : typedSlug(w.slug) ?? (w.slug ? "your workspace" : "");
const row = (name: string, says: string): string => `  ${name.padEnd(11)}${says}`;
/** The usual load just as the Start page gets it: out of the link that stands already, else out of the step that makes one. */
const usualLoad = (start?: Next, link?: string): number | undefined =>
  Number(link ? new URL(link).searchParams.get("at") : start?.arguments["usual-load"]) || undefined;
/**
 * What a run costs at the most. Where RightNow names both ways, the person's own GPUs stand first as soon as a run can start
 * there, and until then second, with that said: only the way that is open can be taken.
 */
function costRows({ at_most_cents: most, open }: CardFacts, ways: readonly Way[], payment?: string): string[] {
  const atStart = payment ? fold(payment, 68).map((line, i) => row(i === 0 ? "At Start" : "", line.trim())) : [];
  const back = "What the run does not use returns to your balance", opens = open.includes("theirs");
  const restarts = [row("", "If your computer restarts after our first version was made"), row("", "available to it, you pay for what the run used, and for its"), row("", "fixed part, if it has one.")], needs = ownNeeds();
  // Whoever serves a model on these GPUs has to know it before the order, and not only once the computer is lent.
  const takes = [row("", "While the run works, nothing else can use them, and"), row("", "a model served on them is offline."), ...(needs ? fold(needs, 68).map(line => row("", line.trim())) : [])];
  if (most.ours === undefined) return most.theirs === undefined ? [] : [row("At most", `${usd(most.theirs)} on your own GPUs, your GPU time is free`), ...atStart, ...restarts, row("", back), row("Your GPUs", "nothing else can use them while the run works, and"), ...takes.slice(1)];
  if (most.theirs === undefined) return [row("At most", `${usd(most.ours)}. ${back}`), ...atStart];
  const home = opens ? ways.find(w => w.where === "theirs")?.personal_at_most_cents : undefined;
  const yours = row("Your GPUs", opens ? `at most ${usd(most.theirs)} for a company, your GPU time is free` : `at most ${usd(most.theirs)}, your GPU time is free. Not open today`), ours = row("Our GPUs", `at most ${usd(most.ours)}`);
  // That total is a company's: nobody said yet whose run it is.
  const whose = home !== undefined ? [row("", `${usd(home)} for your own use: add --personal`)] : [row("", "For your own use on your computer: add --personal")];
  return [...(opens ? [yours, ...whose, ...restarts, ...takes, ours, ...atStart] : [ours, ...atStart, yours]), row("", back)];
}
/** Nobody knows beforehand how long a run takes. Where RightNow names no hours, no figure stands here: only that it is no matter of minutes, and needs no open window. */
export const HOW_LONG = "can take some hours. It goes on without this window";
/** On their own GPUs it needs two things: a piece of the run ends with the window that lends the computer, and with the computer itself. */
export const HOW_LONG_THEIRS = ["can take some hours. That computer stays on,", "and so does the window that lends it"] as const;
/** And where this very window lends the computer. */
export const HOW_LONG_HERE = "can take some hours. Keep this window open";
/** After Start, for whoever follows a run that works somewhere else than in this window. */
const STARTED = {
  ours: ["A run can take some hours. You can close this window, the run goes on.", "RightNow emails you when it ends. Ctrl-C only stops following it here."],
  theirs: ["Keep the computer with the GPUs on, and the window open that lends it.", "If that window closes, go back to that computer.", AGAIN_SOON,
    "RightNow emails you when it ends. Ctrl-C here only stops following it."],
} as const;
/** The line that gets a kit this company already has, where the check names one before the new run. */
function kitHere(next: Result["next"]): Next | null {
  const first = next?.[0], id = first?.arguments.id;
  if (!first || typeof id !== "string") return null;
  const { argv, arguments: a } = first;
  if (first.tool === "rightnow_run") return !first.run_on && argv[1] === "run" && argv[2] === id ? first : null;
  if (a["no-send"] !== true || !argv.includes("--no-send") || typeof a["expect-kit"] !== "string" || !sameDownload(first, id, a["expect-kit"])) return null;
  if (first.tool === "rightnow_kit_pull") return first.run_on ? null : first;
  // The check can name a deploy on another computer. Here offer only the download with its original checks.
  const take = (k: string) => typeof a[k] === "string" ? a[k] : undefined;
  return nextStep(["kit", "pull"], { name: "id", value: id }, {
    "expect-kit": a["expect-kit"], "no-send": true, workspace: take("workspace"), "workspace-id": take("workspace-id"),
    "expect-files": take("expect-files"), gpu: take("gpu"),
  });
}
/** The rule for the answers, and what their load or this model has to say about it. */
const answersRows = (rule: AnswerRule, offer: AnswersOffer): string[] =>
  [row("Answers", `${answersName(rule)}. The Start page can change it`), ...(offer.recommended ? [row("", `RightNow recommends --answers ${offer.recommended}.`)] : []), ...(offer.why ? fold(offer.why, 68).map(line => row("", line.trim())) : [])];
/** A model that writes no text is measured with as many as its person sends in one call, and its kit is fast for just that. */
const callRows = (load: number | null, sized: boolean, noKit: boolean, own: boolean, /** RightNow takes the number there too. */ named = false): string[] => own && !sized
  ? [row("Measured", "with one in a call, on your own GPUs"), ...(noKit ? [] : [row("", "The kit is fast for one in a call."), row("", "Any other number runs as before.")]), ...(named ? [row("", "Several in one call: --sizes rows:N")] : [])]
  : [...(load ? [row("Your code", load === 1 ? "sends one at a time" : `sends ${callLoad(load)}`)] : sized ? [] : [row("Measured", "one at a time. Several in one call: --usual-load N")]),
    ...(noKit ? [] : [row("", "The kit is fast for what is measured."), row("", "Any other size runs as before, unless your"), row("", "model brings it to that size first.")])];
/** Whose run it is: the price and the terms go by that word. */
const forRows = (personal: boolean | undefined): string[] => personal === undefined ? [] : personal ? [row("For", "you: a personal run")] : [row("For", "a company: production"), row("", "For your own use: add --personal")];
/** What decides before the yes. Nobody finds it out after it. */
const hereRows = ({ this_computer: shut, lacks = [] }: Checked): string[] => {
  const says = shut ? [shut.says] : lacks;
  return says.length ? ["", "  About this computer:", ...says.flatMap(line => fold(line))] : [];
};
/** The check as one short card. Only what RightNow said, in as few words as it takes, and the target that was typed. Its facts are the ones that the Start page is handed (prepared.ts). */
export function card(c: Checked, workspace: string, m = marks(), kit: Next | null = null): string {
  const one = c.candidates?.[0], f = cardFacts({ ...c, usual_load: c.usual }, c.runs_on);
  return [`${c.model} on ${c.count}x ${gpuName(c.gpu)}`, "",
    // A name that was read as another one is said before anything is paid for it.
    ...(c.gpu_says ? [...fold(c.gpu_says), ""] : []),
    // What the memory holds is not what a run takes today, so the card names no number of requests.
    ...forRows(c.personal),
    ...(c.gpus_here ? [row("GPUs", `${c.gpus_here.asked} of the ${c.gpus_here.here} in this computer. Other number: --count N`)] : []),
    ...checkedLines(c.checked, undefined, m),
    ...(hasMemory(c.checked) && !specificFit(one) ? [] : [row("Fit", f.fit === "fits" ? `${m.done} fits` : "not sure yet. The run finds out")]),
    ...(one?.target_said ? ["", ...fold(targetSaidWords(one.target_said, `${c.count}x ${gpuName(c.gpu)}`, c.target ?? null)), ""] : []),
    ...(c.target ? [row("Target", targetWords(c.target))] : []),
    ...f.goals.map((g, i) => row(i === 0 ? "Aims for" : "", goalWords(g))),
    ...(c.sizes ? ["", ...sizesShown(c.sizes).flatMap(line => fold(line)), ...(c.sizes.kit_says ? fold(c.sizes.kit_says) : []), ""] : c.measured_says ? ["", ...fold(c.measured_says), ""] : []),
    ...costRows(f, c.places ?? one?.places ?? [], paysAtStart(c)),
    row("We make", "kernels for this model on this GPU, each version"), row("", "measured beside the original"),
    ...(c.no_kit ? NO_KIT_LINES.map((line, i) => row(i === 0 ? "Kit" : "", line)) : [...(f.kit_included ? ["in the price, if the run makes one"] : c.kit_payment === "second_payment" ? ["a second payment, after the result"] : []), kitMadeFor(gpuName(c.gpu))].map((line, i) => row(i === 0 ? "Kit" : "", line))),
    ...lastStartWords(c.last_start).rows.map(([name, says]) => lastStartRow(row(name && "Last start", ""), says)),
    ...(c.kit_covers && !c.no_kit ? ["", ...fold(c.kit_covers), ""] : []),
    ...kitLengths(c.reads, c.runs_on === "theirs" && !c.no_kit).flatMap(line => ["", ...fold(line), ""]),
    ...(c.answers && f.answers ? answersRows(f.answers, c.answers) : []),
    // A target names its own load, and its row says it.
    ...(c.target ? [] : writesNoText(c) ? callRows(f.usual_load, !!c.sizes || saysSeveral(c.measured_says), !!c.no_kit || (!!c.sizes?.kit_says && !namesMore(c.sizes.sent)), c.runs_on === "theirs", !!c.own_sizes_most) : f.usual_load ? [row("Usual load", `${f.usual_load} at once`)] : []),
    ...(f.shared ? [row("Card", cardSays(f.shared)), ...(f.shared === "alone" ? [row("", "Other programs on it too: --shared-card yes")] : [])] : []),
    ...(typeof c.half_precision === "boolean" ? fold(halfSays(c.half_precision)!, 68).map((line, i) => row(i === 0 ? "Beside" : "", line.trim())) : []),
    ...(c.level ? [levelRow(c.level, false)!, ...(c.level === "ultra" ? [ULTRA_COST] : [])].map((line, i) => row(i === 0 ? "Level" : "", line)) : []),
    ...(c.level_hours && !(c.runs_on === "theirs" && c.card_hours) ? [hoursRow(c.level_hours), c.lends_here ? "Keep this window open" : c.runs_on === "theirs" ? "That computer and its lending window stay on" : "It goes on without this window"] : c.runs_on === "theirs" && c.card_hours ? [hoursRow(c.card_hours), ...(c.lends_here ? ["Keep this window open"] : ["That computer stays on, and so does the window that", `lends it. Lend it for at least ${c.card_hours.longest} hours`])]
      : c.lends_here ? [HOW_LONG_HERE] : c.runs_on === "theirs" ? HOW_LONG_THEIRS : [HOW_LONG]).map((line, i) => row(i === 0 ? "Time" : "", line)),
    // A window that lends this computer itself makes a new offer, so what another one leaves is not said there.
    ...(c.runs_on === "theirs" && !c.lends_here && c.lent_press_by && Date.parse(c.lent_press_by) > Date.now() ? fold(lentPressSay(c.lent_press_by)) : []),
    ...(c.runs_on === "theirs" && c.lent_too_short && !c.lends_here ? ["", ...fold(lentShortSay(c.lent_too_short, c.count)), ...lendLonger().flatMap(l => fold(l)), ""] : []),
    ...(workspace ? [row("Workspace", workspace)] : []),
    ...(c.earlier ? ["", ...fold(c.earlier.says), ...(kit ? ["", kit.tool === "rightnow_run" ? "  Read that run:" : "  Get that kit:", "", `  ${scopedLine(kit)}`] : [])] : []),
    // Two pages of one model are open then. Whoever reads the card hears what the older one opens with, and that one press is enough.
    ...(c.open_page ? ["", ...fold(c.open_page.says), "", `  ${c.open_page.link}`] : []),
    ...(c.licence_note ? ["", ...fold(licenceNoteSay(c.licence_note)), "", `  ${c.licence_note.page}`] : []),
    ...(c.before_start ? ["", ...fold(withoutLastStart(c.before_start))] : []),
    ...hereRows(c)].join("\n");
}
/** The check with what its person typed beside it. */
const withTyped = (c: Checked, p: Parsed, usual: number | undefined): Checked =>
  ({ ...c, runs_on: typedSpot(p).runs_on, ...(typedSpot(p).runs_on === "theirs" && { personal: p.flags.has("personal") }), target: c.target ?? targetOf(p), wish: p.flags.get("answers") as AnswerRule | undefined, usual });
const fold = (text: string, width = 76): string[] => text.split(BREAKS).reduce<string[]>((lines, word) => {
  if (lines.at(-1)!.length + word.length + 1 > width) lines.push("  " + word); else lines[lines.length - 1] += (lines.at(-1) === "  " ? "" : " ") + word;
  return lines;
}, ["  "]);

/** What an order is known by at RightNow. While one is open for these, no second one starts, whatever else was typed. */
const SAME_RUN = ["gpu", "count", "engine", "engine-version", "workspace", "human", "target-ms", "at-load"];
const sameTarget = (a: Target | null, b: Target | null): boolean =>
  a === null || b === null ? a === b : a.metric === b.metric && a.value === b.value && a.at_load === b.at_load;

/** A missing or conflicting reading is different from a run known to have no target. */
function runTarget(detail: Result | null): Target | null | undefined {
  const data = detail?.data as { one_job?: { target?: Target | null } | null; live?: Pick<RunLive, "target"> | null; review_required?: boolean } | undefined;
  // A disputed measurement can hide both targets in the run answer.
  if (data?.review_required) return;
  const job = data?.one_job?.target, live = data?.live?.target;
  if (live === undefined) return job;
  const target = live && { metric: live.metric, value: live.value_tenths_ms / 10, at_load: live.at_load };
  return job === undefined || sameTarget(job, target) ? target : undefined;
}

/**
 * The run that is open for this model on these GPUs. It keeps the settings that it was started with, so whoever typed another
 * target reads both, and when theirs can start. For the same setup it stays the one line that it was.
 */
async function openRun(id: string, c: Checked, p: Parsed, read: () => Promise<Result>): Promise<string> {
  const asked = c.target ?? targetOf(p), more = [...p.flags.keys()].some(k => !SAME_RUN.includes(k)), name = `A run for ${c.model} on ${c.count}x ${gpuName(c.gpu)} is open already`;
  const its = runTarget(await read().catch(() => null));
  const unknown = its === undefined, other = !unknown && !sameTarget(asked, its);
  if (!other && !unknown && !more) return `A run for this model on these GPUs is open already: ${id}`;
  return [`${name}${other ? ", with another target" : ""}.`, "",
    ...(other ? [row("Open run", its ? targetWords(its) : "no target"), row("Yours", asked ? targetWords(asked) : "no target")] : []), row("Run", id), "",
    ...(unknown ? ["  The open run's target could not be confirmed."] : other ? [] : ["  It keeps the settings that it started with, not the ones you typed now."]),
    "  One run of a model on the same GPUs can be open at a time.", "  Yours can start when that one has ended."].join("\n");
}

/** The states of a run that has worked. In every other one it may never have begun. */
const BEGUN = ["measuring", "provisional", "confirmed", "verified", "no_gain"];
/**
 * The run that was found beside the prepared page. RightNow names an order there that may only wait for its review or its
 * price too, so nothing but the run's own answer says that it has started. One that cannot be read now is an open one.
 */
async function foundRun(id: string, read: () => Promise<Result>): Promise<string[]> {
  const d = await read().then(r => r.data as { state?: string; waiting_on?: string | null; held_at?: string | null; step?: { code?: string } | null } | null, () => null);
  if (d?.state && BEGUN.includes(d.state)) return [`A run for this model and these GPUs has started: ${id}`];
  const review = d?.state === "waiting" && !d.held_at && d.step?.code !== "held" && (d.waiting_on === "review" || d.step?.code === "in_review");
  return [`A run for this model and these GPUs is open: ${id}`, ...(review ? ["  It has not started yet. RightNow reviews it first."] : [])];
}

/**
 * A GPU that is nowhere in RightNow's list, for a person: said as that, with the way to the list. Any other answer, and a
 * list that cannot be read now, keeps the check's own words. So does a check that found the name, or names near it.
 */
async function unknownGpu(r: Result, p: Parsed, list: () => Promise<Result>): Promise<Result> {
  if ((r.data as Checked).gpu_near?.length || (r.data as Checked).gpu_says) return r;
  const typed = p.flags.get("gpu"), one = (r.data as Checked).candidates?.[0], kind = typeof typed === "string" ? typed.split(":")[0]!.toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9._-]{0,39}$/.test(kind) || kind === "here" || one?.fit?.verdict === "fits" || one?.places || (r.data as Checked).places) return r;
  const gpus = await list().then(x => (x.data as { gpus?: { kind: string }[] }).gpus, () => undefined);
  if (!gpus?.length || gpus.some(g => g.kind === kind)) return r;
  const checked = (r.data as Checked).checked;
  if (hasNo(checked)) return { ...r, exit: "usage" };
  const step = r.next?.find(n => n.argv[1] === "check" && n.argv.includes("--gpu"))?.argv, gpu = step?.[step.indexOf("--gpu") + 1], count = step?.includes("--count") ? step[step.indexOf("--count") + 1] : "1";
  const like = nearest(kind, gpus.map(g => g.kind), 3, 0.6);
  return { ...r, exit: "usage", text: [`${marks().failed} RightNow has no GPU named ${kind}. Nothing was ordered.`,
    ...checkedLines(checked), ...(like.length ? [`  The nearest name${like.length === 1 ? "" : "s"}: ${like.join(", ")}`] : []), "  See the GPUs that it has:", `  ${ownLine("catalog")}`,
    ...(gpu && gpus.some(g => g.kind === gpu) ? ["  This model can run today on:", `  ${ownLine("optimize", p.words[1]!, "--gpu", gpu, ...(count && count !== "1" ? ["--count", count] : []))}`] : [])].join("\n") };
}

/** A yes belongs to this pair alone. A changed pair needs another answer, including at the final check before Start. */
async function withCopy(p: Parsed, io: Io, d: Pick<PersonDeps, "sure" | "ask">, check: (line: Parsed, yes?: Next) => Promise<Result>): Promise<Result> {
  const seen = new Set<string>();
  let yes: Next | undefined;
  const ask = d.sure ?? d.ask ?? answeredYes;
  for (;;) {
    const r = await check(p, yes), copy = copyOffered(r), gone = copyIsGone(r) && p.flags.has("converted-copy-of");
    if ((!copy && !gone) || io.json || io.copyAsked || io.entry !== "shell") return r;
    const flags = new Map(p.flags);
    flags.delete("body-sha256");
    if (!copy) {
      // An earlier yes was only for the two commits that were shown.
      const again = r.ifYes;
      if (!again || again.argv[1] !== "check" || typeof again.arguments.model !== "string" || io.signal?.aborted) return r;
      io.err(fitHint(COPY_ENDED, 78));
      if (!await ask("Check the original model instead? [y/N] ", io.signal) || io.signal?.aborted)
        return { command: p.words[0]!, exit: "stopped", data: { started: false }, text: "Nothing was ordered." };
      for (const name of ["revision", "converted-copy-of", "record-sha256", "record-kept"]) flags.delete(name);
      yes = again;
      p = copyParsed(p, { words: [p.words[0]!, again.arguments.model], flags });
      continue;
    }
    const pair = copy.model_commit + copy.copy_commit;
    const asks = !seen.has(pair) && !io.signal?.aborted;
    if (asks) io.err(copyPair(copy));
    if (!asks || !await ask(`${COPY_QUESTION} [y/N] `, io.signal))
      return { command: p.words[0]!, exit: "stopped", data: { started: false }, text: "Nothing was ordered. To go on, check a model that has .safetensors files." };
    seen.add(pair);
    if (p.flags.has("call") && p.flags.get("revision") !== copy.copy_commit)
      return { command: p.words[0]!, exit: "refused", data: { started: false }, text: [recordCopy(copy.copy_commit),
        ...linesAgain(p.flags.get("call") as string, (at, whose) => recordCopyStep(String(r.ifYes!.arguments.model), copy, at, whose))].join("\n") };
    for (const [k, v] of Object.entries(copyFlags(copy))) flags.set(k, v);
    yes = r.ifYes!;
    const model = yes.arguments.model;
    p = copyParsed(p, { words: [p.words[0]!, typeof model === "string" ? model : p.words[1]!], flags });
  }
}

/** A pinned check or a recorded call keeps its own workflow. Only its copy question is interactive. */
export function copyAtTerminal(p: Parsed, io: Io, first: Promise<Result>, run: PersonDeps["run"]): Promise<Result> {
  if (io.copyAsked || !sendsHere(io, process.env)) return first;
  return withCopy(p, io, {}, (_, yes) => yes ? run(yes.argv.slice(1, -1), { ...io, copyAsked: true }) : first);
}

export async function orderHere(p: Parsed, io: Io, d: PersonDeps): Promise<Result> {
  const profile = activeProfile();
  if (profile) io.err(`Workspace  ${profile.workspace}`);
  const open: Open = { keys: () => undefined, lent: null };
  try { return await withCopy(p, io, d, (line, yes) => ordered(line, io, d, open, yes?.arguments["workspace-id"])); } finally {
    // Whatever went wrong around it: this computer is never left lent with nobody here, and a run that works on it goes on to its end.
    const on = open.lent;
    if (on && !on.lent.ended()) {
      // Start went through, so a run can be on its way here. It would end with the offer.
      const waits = on.lent.owed();
      if (waits) beside(() => on.shared.say(told(SAYS.stillWaits)));
      else if (on.lent.order() === null) on.lent.takeBack(); else beside(() => on.shared.say(told(SAYS.broke)));
      if (waits) await moving(on.shared, on.lent, SAYS.waiting, on.lent.moved);
      if (!on.lent.ended()) await moving(on.shared, on.lent, on.lent.order() === null ? SAYS.clearing : SAYS.working, on.lent.over);
    }
    open.keys();
  }
}

/** What has to be ended on every way out: the keys that go to nobody, and this computer while it is lent. */
interface Open { keys: () => void; lent: { lent: Lending; shared: Shared } | null }
async function ordered(p: Parsed, io: Io, d: PersonDeps, opened: Open, copyWorkspace?: unknown): Promise<Result> {
  const env = d.env ?? process.env, m = marks(env), now = d.now ?? Date.now, on = colourOn(io.tty?.err === true, env), wide = (s: string) => narrowed(s, io.tty?.errColumns), say = (s: string) => io.err(paintLines(wide(s), on, m)), quiet = (s: string) => wide(s).split("\n").forEach(l => io.err(dimLine(l, on)));
  // The steps speak through this command: their own lines are for whoever takes them one by one.
  const inner: Io = { ...io, copyAsked: true, err: () => undefined }, ask = d.ask ?? ((q: string, signal?: AbortSignal) => q === "" && signal ? quietEnter(signal) : answeredYes(q, signal, true));
  const profile = activeProfile(), alias = typedProfile(), scope = profile ? ["--workspace", profile.workspace, "--workspace-id", profile.workspaceId] : [];
  // nextStep adds the typed name for a shell only. The commands here already share this profile, including its saved page.
  const local = (n: Next): Next => alias && n.argv.at(-3) === "--profile" && n.argv.at(-2) === alias && n.argv.at(-1) === "--json"
    ? { ...n, argv: [...n.argv.slice(0, -3), "--json"] } : n;
  const step = (n: Next, how: Io = inner) => {
    const argv = local(n).argv.slice(1).filter(w => w !== "--json");
    if (profile) {
      // Keep the reviewed ID and digest intact. The command rechecks both and the slug on the current sign-in.
      const at = argv.indexOf("--workspace-id");
      if (at < 0 || argv[at + 1] !== profile.workspaceId || !argv.includes("--check-sha256")) {
        throw usage("Keep the workspace ID and the check from the original reviewed command.", "Do not submit again. Confirm the original request and workspace first.");
      }
      argv.push("--workspace", profile.workspace);
    }
    return d.run(argv, how);
  };
  const during = async <T>(what: string, does: () => Promise<T>): Promise<T> => { const line = liveLine(io, { env }); line.set(f => `${f} ${what}`); try { return await does(); } finally { line.stop(); } };
  const stopped = (what: string, started: false | null = false): Result => ({ command: "optimize", data: { started }, text: `${m.going} ${what}`, exit: "stopped" });

  // A word for this command alone: the check and the page know nothing of it.
  const wholeLine = p, here = p.flags.get("gpu") === "here", noLend = p.flags.has("no-lend");
  if (noLend && !here) throw usage("--no-lend goes with --gpu here.", "Leave it out. Nothing was sent.");
  p = copyParsed(p, { flags: new Map([...p.flags].filter(([k]) => k !== "no-lend")) });
  const typedLine = p;
  // A slip in the typed line is said at once, before a sign-in and before anything is asked of RightNow.
  // Reading it can add to it: the commit in a model's link. So the order goes on with what was read, never with a copy from before.
  p = asPerson(p);
  const given = p.words[1]?.trim() ?? "";
  d.typed?.(p);
  if (here && !noLend) await ownCommand()?.askOpens(env, io.signal, d.system);
  const overThere = here && !noLend && d.there && (d.here ?? d.person ?? personHere(io, env)) ? await orderThere(typedLine, io, env, d.there, d.system) : null;
  if (overThere) return overThere;
  /** This computer can't be lent: the fact, and the step that leads on. */
  const notThis = (shut: { open?: boolean; reason: string; says: string }): Result => {
    const { reason, says } = shut;
    say(marked(m.going, says));
    return { command: "optimize", data: { started: false, this_computer: shut }, exit: "refused",
      text: told(["root_user", "root"].includes(reason) && !systemHeld(says) && (!rootCanLend() || says.includes("ordinary user")) ? ROOT_NEXT : MENDED.includes(reason) ? MEND_NEXT : SAYS.another) };
  };
  // Known before a sign-in and before RightNow hears of the model. What stands here goes on.
  const root = here && !noLend && typedSpot(p).runs_on === "theirs" ? await rootFirst(d.system, env, io.signal) : undefined;
  if (root && !await d.lend?.stands().catch(() => null)) return notThis({ open: false, reason: root.reason, says: root.says.join(" ") });
  let who: Result;
  try { who = await during("Signing in", () => d.run(["whoami"], inner)); } catch (e) {
    if (!(e instanceof CliError) || !SIGNED_OUT.includes(e.code) || unreadSignIn(e)) throw e;
    if (here && !noLend && ownRoadHere() && !p.flags.has("between") && !await d.lend?.stands()) {
      const { gpu, gpus } = await readGpus();
      if (gpu && allWorking(gpu, gpus)) throw new CliError("start_refused", NONE_FREE, "machine", "Nothing was ordered. Try again when a GPU is free.", { data: { reason: "gpu_busy" } });
    }
    const shut = here && !noLend && closedToday(systemHere());
    if (shut && shut.reason === "wall_not_open") say(shut.says.join("\n"));
    say(`${m.wait} Sign in first.`);
    // The workspace that they typed is the one to sign in for. A code that nobody entered yet comes with its own next step.
    const pin = p.flags.get("workspace"), login = await d.run(["login", ...(typeof pin === "string" ? ["--workspace", pin] : [])], io);
    if ((login.data as { state?: string } | undefined)?.state === "pending") return login;
    who = await d.run(["whoami"], inner);
  }
  const w = (who.data as { workspace: { id: string; name?: unknown; slug: string } }).workspace, name = company(w);

  const typed = [...p.flags].flatMap(([k, v]) => k === "workspace" ? [] : v === true ? [`--${k}`] : [`--${k}`, v]);
  const slug = p.flags.get("workspace");
  // They typed the GPU and the target themselves, and the page may say so. This computer's own GPUs name themselves. Who wrote the reason out has said it.
  // In an editor's terminal nobody knows who typed (profiles.ts editorTerminal), so nothing is said of a person there.
  const sits = d.here ?? d.person ?? personHere(io, env), why = !sits ? [] : [...(p.flags.get("gpu") === "here" ? [] : ["gpu:named_by_person"]), ...(p.flags.has("target-ms") ? ["target:named_by_person"] : [])];
  // A page or a pinned commit resolves a name that is also a folder. Leave the page's query behind.
  const modelPage = !p.flags.has("made-from") && !p.flags.has("revision") && modelOfLink(given, true);
  const checkName = modelPage && given !== `${modelPage.model}/` ? `https://huggingface.co/${modelPage.model}` : p.words[1]!;
  const asking = ["check", checkName, ...typed, ...(why.length && !p.flags.has("why") ? ["--why", why.join(",")] : []), "--workspace", typeof slug === "string" ? slug : w.slug, "--workspace-id", typeof copyWorkspace === "string" ? copyWorkspace : w.id];
  if (here) quiet(fitHint(HERE_SENDS, 78));
  // Asked beside the check, so nobody waits for it twice.
  const lacking = here && !noLend && ownRoadHere() ? (d.lacks ?? lacksHere)(env, quiet) : null;
  const parent = p.flags.get("made-from"), folder = typeof parent === "string" ? p.words[1] : undefined;
  // A folder has its own question. Keep the screen still until it is answered.
  const checked = await (folder ? d.run(asking, { ...io, copyAsked: true, noQuestion: true }) : during("Checking the model", () => d.run(asking, { ...inner, noQuestion: true }))).catch(e => {
    // They typed one line and get that line back without the target. The check inside it was never theirs.
    const plain = e instanceof CliError && e.code === "target_not_taken" ? [...p.flags].filter(([k]) => k !== "target-ms" && k !== "at-load").flatMap(([k, v]) => v === true ? [`--${k}`] : [`--${k}`, v]) : null;
    throw plain ? Object.assign(e, { person: `Nothing was ordered.\nNext: ${ownLine("optimize", p.words[1]!, ...plain)}` }) : e;
  });
  if (copyOffered(checked) || copyIsGone(checked)) return checked;
  const c = checked.data as Checked, start = checked.next?.find(n => n.argv.includes("--start-only"));
  // A press already made takes precedence over any saved Start page.
  if (c.start_unconfirmed || c.start_pending?.waiting_for === "opening") return { ...checked, command: "optimize", exit: "refused" };
  if (c.start_pending?.waiting_for === "payment") {
    if (c.checked) say(checkedLines(c.checked, undefined, m).join("\n"));
    say(`${m.wait} Start was pressed for this already, and its card payment is still open. Finish it on that page.`);
    return stopped("Nothing more was ordered.");
  }
  const revision = c.model_revision ? resolvedRevision(p.flags.get("revision") ?? c.requested_revision ?? c.model_revision) : undefined;
  const ownFiles = (checked.data as { own_files?: { files_sha256: string } }).own_files;
  if (folder && !ownFiles) return checked;
  if (io.signal?.aborted) return c.start_pending ? stopped("Stopped waiting. Check the original Start page for the result.", null) : stopped("Stopped. Nothing was ordered.");
  // What starts on this very computer needs a person who sits here. Where an agent opened this terminal, the lines for another window stand, as ever.
  const typedModel = String(parent ?? p.words[1]), model = sameModel(typedModel, c.model) ? c.model : typedModel;
  const theirs = typedSpot(p).runs_on === "theirs", between = p.flags.get("between");
  const lend = d.lend && here && theirs && !noLend && sits && !profile && !env.RIGHTNOW_PROFILE ? d.lend : null, stands = await lend?.stands().catch(() => null) ?? null;
  const shared: Shared = { io, env, m, now, say, quiet, run: d.run };
  /** From here on no key goes to the screen or waits for the next question. */
  const mute = (): void => { opened.keys(); opened.keys = quietKeys(); };
  /** `count`: with how many GPUs a new offer is made. What stands here goes on with the ones that it has. */
  const lendNow = (road: Lend, says: string, count?: number, waits = false): Lending => {
    mute();
    say(marked(m.wait, says));
    io.err("");
    const lent = lending((mine, heard) => road.start({ workspace_id: w.id, ...(count !== undefined && { count }), ...(typeof between === "string" ? { between } : c.card_hours && { longest: c.card_hours.longest, ...(c.level && { long: true as const }) }), model, ...(folder ? { folder } : revision && { revision }), ...(waits && { resumes: true as const }) }, mine, heard), io, say, waits);
    opened.lent = { lent, shared };
    return lent;
  };
  /** A run on this very computer, and then its kit. */
  const alongside = async (lent: Lending, road: Lend, id: string): Promise<Result> => andKit(await together(shared, lent, road, id, model));
  const andKit = (r: Result): Promise<Result> | Result => sits ? kitAfter(r, endedHere(r, m), { io, say, ask, sure: d.sure ?? ((q, signal) => answeredYes(q, signal)), free: () => opened.keys(), run: d.run, fits: async () => here || (d.fits ?? kitFits)(r) }) : endedHere(r, m);
  if (c.open_order_id) {
    const id = c.open_order_id;
    if (c.checked) say(checkedLines(c.checked, undefined, m).join("\n"));
    say(`${m.done} ${await during("Reading the open run", () => openRun(id, c, p, () => d.run(["run", id, ...scope], inner)))}`);
    // It works on this very computer, and its window is gone: the same line brings it back.
    if (lend && stands?.what === "run" && stands.run === id && !stands.works) {
      const lent = lendNow(lend, SAYS.back, undefined, true);
      await moving(shared, lent, SAYS.getting, lent.shown);
      // A code is for a new Start, so the run is over at RightNow. This window was for that run alone, and nobody waits here for a Start that no page shows.
      if (!lent.order() && lent.code() !== null) {
        lent.takeBack();
        await moving(shared, lent, SAYS.waiting, lent.moved);
      }
      return lent.order() ? await alongside(lent, lend, lent.order()!.id) : await notLent(shared, lent, lend, async () => {
        const left = await lend.stands().catch(() => null);
        return left?.what === "run" ? left.waits ? SAYS.standsSoon : SAYS.stands : SAYS.runOver;
      });
    }
    const follow = io.signal?.aborted ? null : await ask("Follow the open run here? [Y/n] ", io.signal);
    if (follow === null) return stopped("Stopped. That run goes on.");
    if (follow) mute();
    return follow ? await andKit(await d.run(["run", id, "--watch", ...scope], io)) : { command: "optimize", data: { run_id: id }, text: `Follow it later:\n${nextLine(nextStep(["run"], { name: "id", value: id }, { watch: true }))}` };
  }
  // Another run has this computer. That is said before a page is made that could not be used here.
  if (stands?.what === "run" && stands.run !== null) return { command: "optimize", data: { started: false, run_id: stands.run }, exit: "refused",
    text: [...checkedLines(c.checked, undefined, m), ...(stands.works ? [marked(m.wait, stands.unsure ? SAYS.unsure(stands.run, stands.unsure) : SAYS.works(stands.run, stands.away ?? (stands.itself && SAYS.by_itself)))] : [marked(m.wait, stands.stopped ? SAYS.unsaid(stands.run) : SAYS.waits(stands.run, stands.waits)), "", `  ${ownLine("connect", ...(stands.stopped ? ["--stop"] : []))}`, ""]), told(SAYS.another)].join("\n") };
  const wish = p.flags.get("answers") as AnswerRule | undefined;
  const key = JSON.stringify([w.id, p.words[1], ...typed, ...(ownFiles ? [ownFiles.files_sha256] : [])]), kept = c.start_pending ? d.keep?.read() ?? null : null, same = kept?.key === key && kept.until_ms > now() &&
    samePagePlace(kept.link, typedSpot(p)) ? kept : null;
  // The words typed are the same, and still what this check says of the rule for the answers can have changed since. The card names today's, so a page with another one is no page of this order.
  const rule = c.answers ? answersFor(c.answers, wish) ?? c.answers.stands : null, its = same && answersIn(same.link);
  // The same settings typed in other words, or kept by a coding agent of this sign-in: the check itself names that page and its wait.
  const known = c.start_pending && checked.human?.action === "start_run" ? checked.human.link : null, knownWait = checked.next?.find(n => n.argv.includes("--start-attempt"));
  const saved = same && (rule === null || its === rule) ? same : null;
  // A check can return the private wait without the link. Never pair that wait with another saved page.
  const attempt = (n: Next) => n.argv[n.argv.indexOf("--start-attempt") + 1];
  const openedHere = c.start_pending?.opened_at && saved && (!knownWait || attempt(saved.wait) === attempt(knownWait));
  const before = known && knownWait && samePagePlace(known, typedSpot(p)) ? { link: known, wait: knownWait }
    : !known && (openedHere || (!knownWait && start)) ? saved : null;
  const resume = !before && !known && c.start_pending ? knownWait ?? saved?.wait : undefined;
  if (resume) {
    const result = await during("Waiting for the Start page", () => step(resume, io));
    const run = result.data as { id?: string; start_state?: string; review_required?: boolean; changed_on_page?: Changed[] };
    if (!run.id || run.start_state !== "started" || run.review_required) return result;
    d.keep?.write(null);
    say(`${m.done} Started. Run ${run.id}`);
    if (run.changed_on_page?.length) say(`  ${changedSay(run.changed_on_page)}`);
    mute();
    return await andKit(await d.run(["run", run.id, "--watch", ...scope], io));
  }
  if (!before && ((kept?.key === key && kept.until_ms > now() && !same) || (known && !samePagePlace(known, typedSpot(p))))) {
    return stopped(`The saved Start page does not confirm this computer. Check again:\n  ${ownLine("check", p.words[1]!, ...typed, "--dry-run")}`);
  }
  if (!start && c.start_pending && !before) {
    if (c.checked) say(checkedLines(c.checked, undefined, m).join("\n"));
    if (same && rule && its !== rule) say(`${m.wait} A Start page for this is open already, from an earlier try. It ${its ? `opens with the answers "${answersName(its)}"` : "names no rule for the answers"}, and this check says "${answersName(rule)}".`);
    return { command: "optimize", data: { started: null }, exit: "stopped", text: "Keep waiting on the original Start page for the result. Do not submit again." };
  }
  // It cannot start, or it needs something else first: the check says it whole, as ever.
  if (!start && !before) {
    const r = folder ? checked : await unknownGpu(checked, p, () => d.run(["catalog"], inner));
    // The check itself went well. The order did not, and a script that reads only the exit code must know it.
    return r.exit || r.human ? r : { ...r, exit: "refused" };
  }

  io.err("");
  const road = lend && !stands?.works ? lend : null;
  const lacks = await during("Looking at this computer", async () => await lacking ?? []);
  // A model can fit even when this computer cannot be lent. Give the local reason before any invitation to Start.
  if (road && c.this_computer) {
    if (c.checked) say(checkedLines(c.checked, undefined, m).join("\n"));
    return notThis(c.this_computer);
  }
  // How long our agent may work changes the total and the page, so it is asked before both. Enter is the default, which was checked already.
  if (c.levels && !before && !p.flags.has("level")) {
    const line = d.line ?? questionLine, offered = c.levels.offered, other = offered.flatMap(one => one.level === "default" ? [] : [one.level]);
    if (c.checked) say(checkedLines(c.checked, undefined, m).join("\n"));
    say([LEVEL_ASK, "", ...levelRows(offered).flatMap(([name, means]) => [`  ${name}`, ...fold(means, 74).map(l => `  ${l}`)]), ""].join("\n"));
    let word = levelAnswer(await line(LEVEL_TYPE, io.signal), other);
    while (word === undefined) { say(levelTyped(other)); word = levelAnswer(await line(LEVEL_TYPE, io.signal), other); }
    if (word === null || io.signal?.aborted) return stopped("Stopped. Nothing was ordered.");
    if (word !== "default") {
      const flags = new Map(wholeLine.flags).set("level", word);
      // The yes to an original model was for the settings that were shown with it.
      flags.delete("body-sha256");
      // Ultra ends at a target, so it is asked for here and never filled in.
      for (let read = word !== "ultra" || !!targetOf(p); !read;) {
        for (const [name, question] of [["target-ms", ULTRA_MS], ["at-load", ULTRA_LOAD]] as const) {
          const said = (await line(question, io.signal))?.trim();
          if (!said || io.signal?.aborted) return stopped("Stopped. Nothing was ordered.");
          flags.set(name, said);
        }
        try { read = !!targetOf(copyParsed(p, { flags: new Map(flags) })); } catch (e) { if (!(e instanceof CliError)) throw e; say(e.message); }
      }
      io.err("");
      return ordered(copyParsed(wholeLine, { flags }), io, d, opened, copyWorkspace);
    }
    io.err("");
  }
  const display = withTyped(c, p, usualLoad(start, before?.link));
  if (model !== typedModel) say(hubNameLine(model));
  const named = checked.next?.find(n => n.argv[1] === "connect")?.arguments.gpus;
  if (here && checked.cardNote && (c.gpus_here || named) && !display.gpu_says?.includes(checked.cardNote)) display.gpu_says = [display.gpu_says, checked.cardNote].filter(Boolean).join(" ");
  say(card({ ...display, lends_here: road !== null, lacks, ...(noLend && { this_computer: undefined }) }, name, m, kitHere(checked.next)));
  io.err("");
  if (road) { say(told(SAYS.nothing)); io.err(""); }
  if (road && farAway(env)) { say(marked(m.going, FAR)); quiet("  tmux new -s rightnow"); io.err(""); }
  let link = before?.link, wait: Next | undefined = before?.wait;
  if (!link) {
    const ready = await during("Preparing the Start page", () => step(start!));
    if (!ready.human?.link || ready.human.action !== "start_run") return ready;
    if (ready.cardNote) say(ready.cardNote);
    link = ready.human.link;
    wait = ready.next?.find(n => n.argv.includes("--wait"));
    if (wait) d.keep?.write({ key, link, wait: local(wait), until_ms: now() + DAY });
  }
  const open = d.open ?? (url => openStart(url, env)), page = link;
  // The page can refuse before anything here is looked at. Now this computer, and only its code makes the page of use.
  // The line for another window names the same GPUs as the check.
  const allOnly = sharedGpuFile();
  const few = allOnly ? null : typeof named === "string" ? named : !road && here && theirs && p.flags.has("count") && typeof c.count === "number" ? await (d.few ?? gpusToLend)(c.count, env).catch(() => gpuForm(c.count)) : null;
  const count = c.gpus_here?.asked ?? c.count, choice = allOnly ? null : few ?? (c.gpus_here ? gpuForm(count) : null);
  const choose = choice?.startsWith("N") ? chooseGpus(count) : "";
  const connects = ["connect", ...(typeof between === "string" ? ["--between", between] : []), ...(choice === null ? [] : ["--gpus", choice]), ...(folder ? ["--model", folder, "--made-from", model] : ["--fetch-model", model, ...(revision ? ["--revision", revision] : [])])];
  // This copy's own place means nothing on another computer, which may not have the program yet: the line that gets it stands first.
  const overThat = linesThere(...connects.map(shellQuote)), lent = road && lendNow(road, SAYS.first, count), otherComputer = [choose, SAYS.page(overThat)].filter(Boolean).join(" ");
  if (lent && road) {
    await moving(shared, lent, SAYS.getting, lent.shown);
    // Start was pressed on an offer of before, which this start goes on with.
    if (lent.order()) return await alongside(lent, road, lent.order()!.id);
    if (lent.ended()) return await notLent(shared, lent, road, otherComputer);
    say(`${m.done} ${SAYS.lent(shortTime(lent.until(), now()))}`);
    io.err("");
  } else if (lend) say(marked(m.wait, stands?.unsure ?? (stands?.itself ? SAYS.itself : SAYS.window)));
  // The page asks for a computer by its code. In an editor's terminal its agent could type that yes too, so it needs another one.
  else if (theirs) {
    if (choose) say(told(choose));
    say(`${m.wait} ${here && !sits && editorTerminal(io, env) ? INTERACTIVE.yes : SAYS.there}`);
    for (const line of here && !noLend ? [ownLine(...connects)] : [...overThat, LENT_ELSE]) quiet(`  ${line}`);
  }
  // The line that lends that computer names the model, so the yes there covers its files too. Where this window lends it, the person has just read that.
  if (theirs) {
    if (!lent && !folder) say(`  ${FETCHES_MODEL}`);
    say(`  ${TEST_DATA}`);
  }
  const code = lent?.code();
  say(code ? marked(m.wait, SAYS.code(code)) : `${m.wait} Review the settings and At most on the Start page, then press Start there.`);
  const opensHere = d.open !== undefined || browserHere(env) === "open";
  if (!opensHere) say(`  ${THERE_OPENS}`);
  quiet(`  ${link}`);
  const pageOnly = new AbortController();
  lent?.codes(next => { if (!pageOnly.signal.aborted) beside(() => { say(marked(m.wait, SAYS.code(next))); quiet(`  ${link}`); }); });
  if (!wait && !lent) return { command: "optimize", data: { started: null }, text: `Once you pressed Start, see the run:\n${nextLine(nextStep(["runs"], null))}` };

  let paying = false, away = false, refused = false, seen = false, works: string | undefined, pressWhy: EndedWhy | undefined, opening: string | undefined;
  const pageOpened = () => {
    if (seen || paying || opening || refused || pageOnly.signal.aborted) return;
    seen = true;
    beside(() => say(marked(m.wait, PAGE_OPENED)));
  };
  if (c.start_pending?.opened_at) pageOpened();
  const press = (reason: unknown, run?: string): void => {
    const word = endedWhy(reason);
    if (refused && pressWhy === word && works === run) return;
    refused = true; paying = false; opening = undefined; works = run; pressWhy = word;
    // Keep the full remedy above the moving line, even on a narrow terminal.
    const say = run ? `${WORKS_SAY} See it at ${runPage(run)}\n${PAYMENT_PAGE}` : word && word !== "not_paid" ? endedSay(word) : null;
    if (say) beside(() => quiet(fitHint(`  ${say}`, 78)));
  };
  const stoppedWaiting = () => stopped(opening ? OPENING_PAGE : pageOnly.signal.aborted ? "Stopped waiting. Check the original Start page for the result." : STILL_THERE, null);
  const payment = (until?: string): void => {
    pageOnly.abort();
    if (until && opening !== until) beside(() => quiet(fitHint(`  ${openingSay(until)}`, 78)));
    opening = until; paying = !until; refused = false;
  };
  // Watched from the first second: whoever has the page open already, or opens the link by hand, is never waited for here.
  // Enter opens it. Until then this terminal reads the keys, so Ctrl-C comes from there.
  const halt = new AbortController(), pressed = new AbortController(), found = new AbortController(), signal = AbortSignal.any([halt.signal, ...(io.signal ? [io.signal] : [])]);
  const tick = d.now ?? monoOf(realClock);
  let readAfter = 0;
  const connection = openingWatch({ ...io, signal }, text => beside(() => quiet(text)));
  const looks: Io = { ...inner, waitedMs: () => now() - began, signal: AbortSignal.any([signal, found.signal]), startConnection: {
    ...connection, lost(error) {
      readAfter = Math.max(readAfter, tick() + (askedS(error) ?? 0) * 1000);
      connection.lost(error);
    },
  }, onEvent: e => {
    if (e.event === "start_refused") press(e.why, e.works_for as string | undefined);
    else if (e.event === "start_waiting") refused = false;
    else if (e.event === "start_pressed") payment(e.waiting_for === "opening" ? e.tries_until_utc as string : undefined);
    else if (e.event === "start_page_opened") pageOpened();
  } };
  if (opensHere) say("  Press Enter to open it in your browser.");
  let enter = new AbortController();
  /** Enter opens the page and Ctrl-C ends the wait. Another question takes the keys, and gives them back. */
  const keys = (own = enter = new AbortController()) => void ask("", AbortSignal.any([signal, pressed.signal, own.signal])).then(yes => {
    if (pressed.signal.aborted || signal.aborted || own.signal.aborted) return;
    // While this computer is lent, only a press of Ctrl-C ends the wait. A terminal that closed is heard by the lending itself.
    if (lent && yes === false) return;
    // Start can have gone through in this very moment. Then one press ends nothing, and the keys are read on.
    if (yes === null && lent && io.counts?.() === false) return mute();
    if (!yes) { lent?.stop(); return halt.abort(); }
    // Nothing said that Enter opens it here.
    if (!opensHere || pageOnly.signal.aborted) return;
    // A browser that cannot be opened is no fault of the lending.
    let opens = false;
    try { opens = open(page); } catch { /* said below */ }
    if (!opens) beside(() => quiet("  No browser opened here. Open the link above."));
  }).catch(() => undefined);
  keys();
  // The person can open this page and still press Start in another tab without its reference.
  // So the same check is asked again and again: when it was asked first, no run
  // for this model and these GPUs was open. A newly open run can have a different target. A computer that is lent here hears
  // of its run by itself, so then nobody asks.
  let elsewhere: string | null = null, discovered: Result | null = null;
  const declined = new Set<string>();
  // Every minute for the first ten, then every five: a page that is open for hours is asked for no more than that. The check is
  // the dearest question of a waiting computer, so each pause is spread (api/client.ts), and many of them never ask together.
  const minute = d.minute ?? ((stop: AbortSignal, ms: number) => new Promise<void>(done => { const t = setTimeout(done, ms); stop.addEventListener("abort", () => { clearTimeout(t); done(); }, { once: true }); }));
  void lent?.moved.then(() => found.abort());
  if (!lent) void (async () => {
    for (const over = AbortSignal.any([signal, pressed.signal, pageOnly.signal]), since = now(); ;) {
      await minute(over, spreadMs(now() - since < 600_000 ? 60 : 300, true));
      if (over.aborted || opening || paying) return;
      if (tick() < readAfter) continue;
      const check = await d.run(asking, { ...(folder ? { ...io, copyAsked: true, noQuestion: true } : inner), signal: over }).then(r => r.data as Checked, () => null);
      if (over.aborted) return;
      if (check?.start_pending?.waiting_for) {
        pageOnly.abort();
        return;
      }
      if (check?.start_pending?.opened_at) pageOpened();
      const open = check?.open_order_id;
      if (over.aborted || opening || paying) return;
      if (!open || declined.has(open)) continue;
      const detail = await d.run(["run", open, ...scope], { ...inner, signal: over }).catch(() => null);
      if (over.aborted || opening || paying) return;
      const wanted = c.target ?? targetOf(p), actual = runTarget(detail);
      if (actual === undefined || !sameTarget(wanted, actual)) {
        enter.abort();
        const description = await openRun(open, c, p, async () => detail ?? { command: "run", data: {} });
        if (over.aborted || opening || paying) return;
        beside(() => say(description));
        const follow = await ask("Follow the open run here? [Y/n] ", over);
        if (over.aborted || opening || paying) return;
        if (follow === null) return halt.abort();
        if (!follow) { declined.add(open); keys(); continue; }
      }
      discovered = detail;
      elsewhere = open;
      return found.abort();
    }
  })();
  let until = now() + DAY;
  const began = now(), line = liveLine(io, { env }), time = () => { const s = Math.round((now() - began) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  let end: Result | undefined;
  const pause = d.pause ?? ((ms: number, signal?: AbortSignal) => new Promise<void>(done => { const t = setTimeout(done, ms); signal?.addEventListener("abort", () => { clearTimeout(t); done(); }, { once: true }); }));
  const waiting = () => away ? "No connection right now. Still waiting" : opening ? "RightNow is opening your run"
    : refused ? pressWhy === "not_paid" ? "Not paid, so no order. You can press Start again" : works ? "Your computer is working on another run"
    : pressWhy ? "Still checking the same request" : "The page refused that press and says why. You can press again there"
    : paying ? "Your payment is open on that page" : seen ? "The page was opened. Waiting for Start" : "Waiting for Start";
  line.set(f => `${f} ${waiting()}   ${time()}`, () => lent ? io.holds ?? "" : seen || opening || (refused && (pressWhy || works)) ? "Ctrl-C to leave" : "Ctrl-C stops waiting, not the page");
  // A look at the page that ends for good ends no lending: its own offer hears the press too.
  const moved = (): boolean => !!lent && (lent.order() !== null || lent.ended() !== null), rest = (ms: number): Promise<unknown> => lent ? Promise.race([pause(ms, signal), lent.moved]) : pause(ms, signal);
  const heard = (): Promise<unknown> => Promise.race([lent?.moved, new Promise<void>(done => { if (signal.aborted) done(); else signal.addEventListener("abort", () => done(), { once: true }); })]);
  try {
    if (!wait) await heard();
    // One look lasts some minutes. The page holds for longer, so it is looked again until the page says that it is over.
    // One line lost, one answer that says nothing or one server that is away ends no wait: the page holds, and the person may be
    // on it right now. Only a run, the page's own end, a stop here, or a refusal that will not change does.
    else for (let next: Next = wait, lost = 0; ;) {
      try { end = await watchReads(true, () => step(next, looks)); connection.back(); lost = 0; } catch (e) {
        if (elsewhere || moved() || (lent && signal.aborted)) break;
        if (lent && !(e instanceof CliError && (e.exit === "network" || e.code === "rate_limited"))) { await heard(); break; }
        if (!passing(e) || signal.aborted || now() - began > DAY) throw e;
        away = true;
        looks.startConnection!.lost(e);
        await rest(Math.min(2_147_483_647, pauseAfter(e, Math.min(60_000, 5_000 * ++lost))));
        while (!elsewhere && !moved() && !signal.aborted && tick() < readAfter) {
          await rest(Math.min(2_147_483_647, Math.ceil(readAfter - tick())));
        }
        if (elsewhere || moved() || (lent && signal.aborted)) break;
        if (signal.aborted) return stoppedWaiting();
        continue;
      }
      away = false;
      const x = end.data as { id?: string; start_state?: string; start_until?: string; waiting_for?: string; tries_until_utc?: string; last_press?: string; ended_why?: string; works_for?: string; opened_at?: string };
      if (x.waiting_for) payment(x.tries_until_utc);
      else if (x.start_state === "ended") { opening = undefined; d.keep?.write(null); }
      else if (x.last_press) press(x.ended_why ?? (x.last_press === "not_paid" ? "not_paid" : undefined), x.works_for);
      else if (x.start_state === "pending") { paying = false; refused = false; opening = undefined; }
      if (x.opened_at !== undefined) pageOpened();
      until = x.start_until ? Date.parse(x.start_until) : until;
      next = end.next?.find(n => n.argv.includes("--wait")) ?? wait;
      if (x.id) lent?.paid();
      if (x.id || elsewhere || moved() || signal.aborted || (end.exit !== undefined && end.exit !== "network") || now() - began > DAY) break;
      // It came back at once and knows nothing new: never asked again without a breath.
      if (x.start_state !== "pending") await rest(5_000);
    }
  } finally { line.stop(); pressed.abort(); }
  // This computer often hears of its run before the page has answered. So the page is asked once more whether that Start was this person's.
  let asked: Result | null = null;
  if (wait && lent?.order() && !lent.ended() && !lent.stopping() && !(end?.data as { id?: string } | undefined)?.id && !signal.aborted) {
    const late = new AbortController(), look = step(wait, { ...inner, signal: AbortSignal.any([signal, late.signal, AbortSignal.timeout(d.page_ms ?? PAGE_MS)]) }).then(r => { asked = r; }, () => undefined);
    void lent.over.then(() => late.abort());
    // The run works here meanwhile, so what Ctrl-C does stands at the end of this line too.
    await moving(shared, lent, "Reading the Start page", look);
  }
  if (asked) end = asked;
  const mine = (end?.data as { id?: string } | undefined)?.id, id = mine ?? elsewhere ?? undefined;
  if (id) besideRenewal(copy => copy.hold("run", id));
  // The page holds for a day. After that its own end is what a lookup without an answer means.
  const over = !id && end?.exit === "refused" && now() >= until;
  if (mine || over) d.keep?.write(null);
  const changed = (end?.data as { changed_on_page?: Changed[] } | undefined)?.changed_on_page;
  if (lent && road) {
    if (mine && !moved() && !lent.stopping()) await moving(shared, lent, SAYS.taking, rest(TAKES_MS));
    const came = lent.order()?.id, run = came ?? mine;
    if (came) besideRenewal(copy => copy.hold("run", came));
    if (run !== undefined) {
      say(mine !== undefined ? `${m.done} Started. Run ${mine}` : marked(m.going, asked ? SAYS.somebody(run) : SAYS.came(run)));
      if (came !== undefined && mine !== undefined && came !== mine) say(told(SAYS.two(came, mine)));
      if (changed?.length) say(`  ${changedSay(changed)}`);
      return await alongside(lent, road, run);
    }
    if (lent.ended() || lent.stopping()) return await notLent(shared, lent, road, opening ? OPENING_PAGE : lent.stopping() ? STILL_THERE : otherComputer);
    // Start may have taken the offer since the last poll, even on another page.
    lent.takeBack();
    await moving(shared, lent, SAYS.waiting, lent.moved);
    const late = lent.order();
    if (late) {
      besideRenewal(copy => copy.hold("run", late.id));
      return await alongside(lent, road, late.id);
    }
    return await notLent(shared, lent, road, opening ? OPENING_PAGE : over || !end?.text ? SAYS.pageOver : end.text);
  }
  if (!id && opening) return end && (end.data as { waiting_for?: string }).waiting_for === "opening" ? end : stoppedWaiting();
  if (signal.aborted) return stoppedWaiting();
  if (!id) return over ? stopped("The Start page ran out. The same line makes a new one. If you pressed Start in its last seconds, the run is here:\n" + nextLine(nextStep(["runs"], null))) : end!;
  const [first, ...more] = mine ? [`Started. Run ${id}`] : await during("Reading the open run", () => foundRun(id, async () => discovered ?? { command: "run", data: {} }));
  say([`${m.done} ${first}`, ...more].join("\n"));
  if (changed?.length) say(`  ${changedSay(changed)}`);
  for (const line of STARTED[theirs ? "theirs" : "ours"]) quiet(`  ${line}`);
  io.err("");
  mute();
  return await andKit(await d.run(["run", id, "--watch", ...scope], io));
}

/** A person's check goes to the workspace that they are signed in to, by its ID, and the card names it. */
type CheckDeps = Pick<PersonDeps, "run" | "sure" | "ask"> & { check(p: Parsed, io: Io): Promise<Result>; typed?(p: Parsed): void };
export async function checkHere(p: Parsed, io: Io, d: CheckDeps): Promise<Result> {
  return withCopy(p, io, d, (line, yes) => checkOnce(line, io, d, yes?.arguments["workspace-id"]));
}

async function checkOnce(p: Parsed, io: Io, d: CheckDeps, copyWorkspace?: unknown): Promise<Result> {
  const one = asPerson(p);
  // A folder has its own workspace preview and asks before sending anything.
  if (one.flags.has("made-from")) return d.check(one, io);
  // A preview sends nothing and asks nobody, so no sign-in is read for it either, and it is no line that a check would take.
  if (!one.words[1] || one.flags.has("workspace-id") || one.flags.has("dry-run")) return d.check(one.flags.has("dry-run") ? one : p, io);
  // A slip in the typed line is said first: before a sign-in is read, and before what a check would send. Read from a copy, since reading adds to it.
  const typed = { ...one, words: [...one.words], flags: new Map(one.flags) };
  d.typed?.(typed);
  let w: { id: string; name?: unknown; slug: string };
  try { w = ((await d.run(["whoami"], { ...io, err: () => undefined })).data as { workspace: typeof w }).workspace; } catch (e) {
    // Without a sign-in RightNow answers for anybody what a public model costs, so the check goes as it always did.
    if (!copyWorkspace && e instanceof CliError && SIGNED_OUT.includes(e.code) && !unreadSignIn(e)) {
      if (!personHere(io, process.env)) return d.check(one, io);
      // The parsed name and commit leave out a link's query. Only the original line knows whether a count was typed.
      const publicOrder = nextLine(nextStep(["optimize"], { name: "model", value: typed.words[1]! }, {
        gpu: str(p, "gpu"), count: str(p, "count"), revision: str(typed, "revision"),
        personal: bool(p, "personal") || undefined, own: bool(p, "own") || undefined,
      }));
      return d.check(one, { ...io, publicOrder });
    }
    throw e;
  }
  const flags = new Map(one.flags); if (!flags.has("workspace")) flags.set("workspace", w.slug); flags.set("workspace-id", typeof copyWorkspace === "string" ? copyWorkspace : w.id);
  if (flags.get("gpu") === "here") io.err(fitHint(HERE_SENDS, 78));
  const words = [...one.words], r = await d.check({ ...one, flags }, io), commit = flags.get("revision");
  // The commit in a model's link belongs in the line that goes on from here, or that line would order another one.
  if (commit !== undefined) one.flags.set("revision", commit);
  if (copyOffered(r) || copyIsGone(r)) return r;
  if (!r.next?.some(n => n.argv.includes("--start-only")) && !(r.data as Checked).open_order_id && !(r.data as Checked).start_pending) return unknownGpu(r, one, () => d.run(["catalog"], { ...io, err: () => undefined }));
  return checkedHere({ ...r, data: { ...(r.data as object), workspace: w } }, { ...one, words });
}
/**
 * `rightnow check MODEL --gpu KIND` for a person: the same card, and the one line that goes on from here. Only an answer
 * that could be started now is said so short. Every other one says its reasons whole, as ever.
 */
export function checkedHere(r: Result, p: Parsed, m = marks()): Result {
  const c = r.data as Checked & { workspace?: { name?: unknown; slug?: string } }, start = r.next?.find(n => n.argv.includes("--start-only"));
  const given = p.words[1]?.trim() ?? "", asked = modelOfLink(given, true)?.model ?? given;
  if (!start || c.candidates?.length !== 1 || c.open_order_id || !sameModel(asked, c.model)) return r;
  const typed = [...p.flags].filter(([k]) => k !== "human" && k !== "why" && !(k === "count" && c.count === 1 && p.flags.get("gpu") !== "here")), plain = typed.every(([, v]) => v === true || /^[A-Za-z0-9._:/,-]{1,100}$/.test(v));
  if (!plain) return r;
  const kit = kitHere(r.next), line = ownLine("optimize", c.model, ...typed.flatMap(([k, v]) => v === true ? [`--${k}`] : [`--${k}`, v]));
  const display = withTyped(c, p, usualLoad(start));
  if (r.cardNote && !display.gpu_says?.includes(r.cardNote)) display.gpu_says = [display.gpu_says, r.cardNote].filter(Boolean).join(" ");
  const notice = asked === c.model ? "" : hubNameLine(c.model) + "\n";
  return { ...r, text: `${notice}${card(display, company(c.workspace ?? {}), m, kit)}\n\n  Nothing was ordered. ${kit ? "For a new run" : "To go on"}:\n\n  ${line}` };
}

interface Money extends Withheld { held_cents?: number | null; charged_cents?: number | null; returned_cents?: number | null }
/** Each has sentences of its own in the long words, and a person has to read them. */
const SAYS_MORE = ["measurement_review", "gain_note", "failure_note", "kit_note", "last_look_note", "own_note", "cancel_note", "report_note", "money_note"] as const;
interface Ended extends Partial<Record<(typeof SAYS_MORE)[number], unknown>> { converted_copy?: MeasuredCopy; id?: string; state?: string; kit_state?: string; review_required?: boolean; under_review?: boolean; question?: unknown; run_url?: string; order?: { gpu_count?: number | null };
  result?: { identical_on_tested?: boolean; best?: { stock_ms_per_token?: number; best_ms_per_token?: number; gain_pct?: number; at_load?: number; outputs?: string; confirmed?: boolean } };
  one_job?: { target?: unknown; cost?: Money | null; kits?: { gpu_kind: string; state: string }[] };
  live?: { phase?: string; result?: string; money?: Money | null; agent_work?: Partial<AgentWork> | null; best?: unknown; target?: { value_tenths_ms: number; at_load: number } | null; target_verdict?: string | null };
  agent_end?: string; agent_gain?: AgentGain; answers_held?: AnswersHeld; focus_reached?: Reached[]; measured_for?: string; charge_note?: string; settled?: boolean; runs_on?: unknown; kit?: { inputs?: KitInput[] } | null }

/** What the least gain of the head stands beside, in one breath with it. */
const RIVAL: Readonly<Record<NonNullable<AgentGain["beside"]>, string>> = { library: "the original at its best settings", engine: "a tuned serving engine", as_it_comes: "your model as it comes" };
/** A row beside a longer name than `row` has room for. What is too long goes on under itself, within 80 columns. */
const wideRow = (name: string, says: string): string[] => fitHint(says, 63).split("\n").map((line, i) => `  ${(i ? "" : name).padEnd(15)}${line}`);

/**
 * The rows of a run that our agent made: its gain is so many times as fast, whatever a call of the model is, and its answers
 * were held to the person's own rule. Every figure and word is one that the long rows say (run-live.ts), so nothing is worked
 * out here: what the settings gave stands apart from our own work, and what only our own bench measured has no row. Null: the
 * long rows say something that this card has no place for, or two of its members do not agree.
 */
function agentCard(d: Ended): { head: string; rows: string[]; limits: string[] } | null {
  const g = d.agent_gain!, w = d.live!.agent_work ?? {}, why = w.why ?? {}, o = why.original?.by === "bench" ? undefined : why.original, held = d.answers_held, goal = d.live!.target, met = d.live!.target_verdict, came = why.target;
  const least = cutTimes(g.times_at_least), engine = why.original?.engine;
  if ((d.agent_end !== undefined && d.agent_end !== "kept") || !g.beside || !(least > 1) || d.result?.best || d.live!.best || (held && held.outside !== 0) || SAYS_MORE.some(k => d[k] !== undefined) || w.settings ||
      // Beside the model as it comes the head holds what the settings gave too, and it may not pass for our own work.
      (g.beside === "as_it_comes" && (g.parts?.settings ?? why.settings_times ?? 1) > 1) || (d.one_job?.target && !goal) ||
      (met === "met" && came !== undefined && came !== "reached") || (met === "missed" && came === "reached")) return null;
  const two = new Map(whyPairs(why, g.parts, g.times_at_least, g.beside)), verdict = met === "met" || met === "missed" ? met : came === "reached" ? "reached" : came ? "not reached" : null;
  const lines = (name: string, ...says: (string | null | undefined | false)[]): string[] => says.filter(x => typeof x === "string" && x !== "").flatMap((x, i) => wideRow(i ? "" : name, x as string));
  return {
    head: `At least ${timesFast(least)} as ${RIVAL[g.beside]}`,
    rows: [
      ...lines("Original", o && `${timeWords(o.ms)} as it comes${o.load !== undefined && o.load !== g.load ? ` ${measuredLoad(o.load, g.beside)}` : ""}`),
      ...lines("From settings", two.get("From settings") ?? two.get("The original, tuned")),
      ...lines("New kernels", two.get("New kernels, on top")), ...lines("Our own work", two.get("Our own work, on top")),
      ...lines("Measured", `${g.load === undefined ? "" : `${measuredLoad(g.load, g.beside)}, `}on ${d.runs_on ? "your" : "a fresh"} machine`, measuredCallSays(g), g.holds_on && HOLDS_ON_SAYS, d.kit?.inputs?.length ? kitInputsSaid(d.kit.inputs) : null, d.measured_for),
      ...lines("Outputs", held?.rule && held.rule !== "identical" && `Held to "${answersName(held.rule)}".`, held ? answersHeldSay(held) : "passed the check"),
      ...lines("Target", goal ? `${goal.value_tenths_ms / 10} ms per token ${atLoad(goal.at_load)}${verdict ? `, ${verdict}` : ""}` : verdict),
      ...reachedRows(d.focus_reached ?? [], true).flatMap(([name, says]) => lines(name.replace("goal", "Goal"), says)),
    ],
    limits: [...whySay({ why: { ...(o && engine && { original: { ms: o.ms, engine } }), ...(came === "beyond" && { target: came }) }, left_out: w.left_out, ahead: w.ahead }, g),
      w.set_aside_says ?? (w.settings_judged?.aside ? examSays(w.settings_judged, "run").join(" ") : undefined), w.call_share?.says].flatMap(x => x ? [fitHint(`  ${x}`, 80)] : []),
  };
}

/**
 * How a run ended, for the person who watched it: one card for a plain good end, a confirmed gain with its kit ready and its
 * amounts the same in both places. A figure for each token stands with its pair, and a gain of our agent with what it was
 * measured beside (agentCard). Any other end keeps the command's own words, which say what it takes.
 */
export function endedHere(r: Result, m = marks()): Result {
  const d = r.data as Ended, b = d.result?.best, paid = d.live?.money, cost = d.one_job?.cost, kit = d.one_job?.kits, amount = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  if ((r.exit !== undefined && r.exit !== "ok") || d.state !== "confirmed" || d.kit_state !== "ready" || d.review_required || d.under_review || d.question || d.live?.phase !== "ended" || d.live.result !== "gain_confirmed" ||
      kit?.length !== 1 || kit[0]!.state !== "ready" || r.human || typeof d.id !== "string" || !ID.test(d.id)) return r;
  // Keep every selector of a checked local download. A plain line is for display only, never an automatic step.
  const pull = r.next?.find(n => n.tool === "rightnow_kit_pull" && n.arguments["no-send"] === true &&
    n.argv.includes("--no-send") && kitStep({ ...r, next: [n] }) === d.id);
  const line = pull ? scopedLine(pull) : ownLine("kit", "pull", d.id);
  // Somebody who may not read the amounts gets no row of them. Amounts in one place alone, or two that differ, are no plain end.
  const unread = !!d.agent_gain && !paid && !cost && d.settled !== false;
  if (!unread && (!amount(paid?.charged_cents) || !amount(paid?.returned_cents) || cost?.charged_cents !== paid!.charged_cents || cost?.returned_cents !== paid!.returned_cents)) return r;
  const money = unread ? null : `${usd(paid!.charged_cents!)}${paid!.returned_cents! > 0 ? `. ${onBalance(paid!.returned_cents!, paid!.balance_withheld_cents).join(" ").slice(0, -1)}` : ""}`;
  const ready = `ready, for Linux with ${d.order?.gpu_count ? `${d.order.gpu_count}x ` : ""}${gpuName(kit[0]!.gpu_kind)}`, get = [...(d.converted_copy ? [d.converted_copy.says, ""] : []), ...(r.cardNote ? [fitHint(`  ${r.cardNote}`, 80), ""] : []), "  Get the kit:", "", `  ${line}`];
  if (d.agent_gain) {
    const made = agentCard(d);
    if (!made) return r;
    return { ...r, text: [`${m.done} ${made.head}`, "", ...made.rows, ...(money ? [...wideRow("Paid", money), ...(d.charge_note ? wideRow("", d.charge_note) : [])] : []), ...wideRow("Kit", ready), ...(made.limits.length ? ["", ...made.limits] : []), "",
      ...get, ...(d.run_url ? ["", "  All figures stand on the run's page.", `  ${d.run_url}`] : [])].join("\n") };
  }
  // The long rows alone say how a target was met, so its row is theirs. Two readings that differ are no plain end.
  const target = d.one_job?.target || d.live.target ? /^ {2}target {2,}(\S.*)$/m.exec(r.text ?? "")?.[1] : undefined, figures = [b?.stock_ms_per_token, b?.best_ms_per_token, b?.gain_pct, b?.at_load];
  if (d.live.agent_work !== undefined || ((d.one_job?.target || d.live.target) && (!target || target.includes("live reading"))) || !b?.confirmed || b.outputs !== "identical" || d.result?.identical_on_tested !== true ||
      !figures.every(amount) || !(b.gain_pct! > 0) || !(b.best_ms_per_token! < b.stock_ms_per_token!)) return r;
  const ms = (x: number) => `${cutWords(x)} ms per token`, load = b.at_load === 1 ? "one request at a time" : `${b.at_load} requests at once`;
  return { ...r, text: [`${m.done} ${b.gain_pct}% faster`, "",
    row("Original", ms(b.stock_ms_per_token!)), row("Yours", `${ms(b.best_ms_per_token!)}, ${load}`), row("Outputs", "identical on the tested requests"), ...(target ? [row("Target", target)] : []),
    ...(paid?.balance_withheld_cents === undefined ? [row("Paid", money!)] : fitHint(money!, 67).split("\n").map((line, i) => row(i ? "" : "Paid", line))), row("Kit", ready), "", ...get, ...(d.run_url ? ["", `  ${d.run_url}`] : [])].join("\n") };
}

/** By the name that this computer's own driver gives its GPU. Not read is no. */
const kitFits = async (r: Result): Promise<boolean> => {
  const kits = (r.data as Ended).one_job?.kits, name = kits?.length ? await readGpus().then(x => x.gpu?.name, () => undefined) : undefined;
  return name !== undefined && kits!.some(k => gpuNamed(name, k.gpu_kind));
};

/** The command that `argv` names, run here with what a person typed or a step named. */
export const inProcess = (find: (words: string[]) => { cmd: { booleans?: readonly string[]; run(p: Parsed, io: Io): Promise<Result> } } | null | undefined) => async (argv: readonly string[], io: Io): Promise<Result> => {
  const hit = find([...argv]);
  if (!hit) throw new MissingStep();
  const p = parse([...argv], new Set(["json", "human", "help", ...(hit.cmd.booleans ?? [])]));
  // This very call stands in that profile already. Its name in a step is for the shell (output.ts nextStep), and any other name is refused as before.
  const typed = typedProfile();
  if (typed !== undefined && p.flags.get("profile") === typed) p.flags.delete("profile");
  return hit.cmd.run(p, io);
};
