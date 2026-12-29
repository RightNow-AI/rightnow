import { Writable } from "node:stream";
import { find } from "./commands.ts";
import { EXIT } from "./core/errors.ts";
import { liveLine, motionOn, type LiveTerminal } from "./core/live.ts";
import { fitHint, narrowed, type Io, type Result } from "./core/output.ts";
import { TAKES_UNUSED } from "./core/press.ts";
import { LENT_ELSE, linesThere } from "./core/packages.ts";
import { lineFor, pick, type Entry, type Picked, type PickList } from "./core/pick.ts";
import { VERSION } from "./core/version.ts";
import { typedLine } from "./core/yes.ts";
import { allWorking, gpuLines, gpuList, NONE_FREE, readGpus, unreadAdvice } from "./machine/doctor.ts";
import { isModelId, modelOfLink } from "./machine/hf.ts";
import { gpuNote } from "./machine/ready.ts";
import { gpuName } from "./one-job.ts";
import { IN_WINDOWS, nameOf, needsHere, ownNeeds, rootCanLend, shutHere, systemHere, WALL_CHECK, WSL_UNREAD } from "./own/able.ts";
import { getsReady, lentHere, ownCommand, ownLine as lendLine, ownRefusesToday } from "./own/road.ts";
import { inProcess, keepOnDisk, keptWords } from "./person-order.ts";
import { BRANCH_LEFT_OUT, doctorCounts, signInWaits } from "./remote.ts";
import { whoHere, type Who } from "./today.ts";

/** Every sentence of this screen. What a person's GPU is called and how much of it is in use comes from rightnow doctor. */
const SAYS = {
  name: `RightNow ${VERSION}`,
  about: ["RightNow optimizes any AI model on any chip, down to the GPU kernel.", "The compiled kit is yours to keep."],
  title: "What next?",
  // The rows of what is known here. A name has eleven letters at the most.
  workspace: "Workspace", signed_out: "not signed in", unread: "a sign-in is saved here and cannot be read right now",
  sign_in: "Sign-in", token: "RIGHTNOW_TOKEN is set. It is used instead of a saved sign-in", kit_key: "RIGHTNOW_TOKEN holds a key for a server. It only downloads kits", waits: "waits for Authorize in your browser",
  start_page: "Start page", page: (model: string) => `${model}, waits for Start`,
  run_here: "Run here", run_works: "in another window", run_waits: "waits for this computer. No window works on it", run_stopped: "stopped here. RightNow did not confirm it yet", run_unread: "something stands here that cannot be read right now", lent: (until: string) => `, lent until ${until}`,
  offered: "Offered", lent_to: "Lent to", offer_works: "in another window", itself: "goes on by itself", gets_ready: "not yet. This computer gets ready by itself", offer_waits: "to a run, but no window holds the offer open", until: (at: string) => `, until ${at}`,
  computer: "Computer", in_windows: IN_WINDOWS, gpu: "GPU", reading: "reading", gpu_unread: "not read",
  from_here: "From here", works: "check a model, order a run, onboard your agent",
  can_lend: "Can be lent", can: WALL_CHECK, no_gpu: "No GPU that a run could use was found here. Run rightnow doctor to check this computer.",
  // The entries.
  go_on_run: "Go on with the run here", go_on_offer: "Go on lending this computer", follow: "Follow the run here", take_back: "Take this computer back", changed: "Nothing was taken back. This changed while the list stood here:", nothing_here: "nothing is offered, and no run works here", back: "Go back to your Start page",
  runs: "See your runs", optimize: "Optimize a model", catalog: "See what you can order", lend: "Lend this computer to a run", login: "Sign in", finish: "Finish your sign-in",
  whose: "See whose key this is", agent: "Onboard your agent", help: "All commands",
  // After "Optimize a model": what the line still needs.
  which_model: "Which model? Hugging Face link or ORG/NAME. Enter goes back.", no_model: "Paste a Hugging Face link or type ORG/NAME.",
  reads_kinds: "Reading the GPU types that RightNow has", which_gpu: "Which GPU?", this_one: (name: string | null) => (name ? `This computer's: ${name}` : "This computer's GPU"), no_kinds: "RightNow's own GPU types could not be read right now.",
  none_ours: "Runs on our GPUs are coming soon.",
  see_kinds: (line: string) => `To see the GPU types: ${line}`, ask_one: (line: string) => `Then ask about one: ${line}`, go_on: (line: string) => `To go on with it: ${line}`,
  other_computer: "My GPU on another computer",
  there: "On that computer, as an ordinary user:", there_needs: "The second line checks the GPU and asks before lending it. Open the Start link on either computer.",
  who_for: "Who is the run for?", depends: "Pick one. The price and terms depend on it.", for_me: "Me, for personal use", for_company: "A company, for production",
  measure: "Something uses this GPU now. If that is your own server with this model, measure it before you see a price: in another terminal, with its own address.",
  same_as: (line: string) => `The same as:  ${line}`,
  unanswered: "Nobody answered, so nothing was chosen.", again: (line: string) => `To see this again: ${line}`,
} as const;

/** What is known of this computer and its sign-in at once: from files alone, with no program started and nothing sent. */
export interface Facts {
  /** Whose sign-in is saved here. RightNow may no longer take it, and nothing here says that it does. */
  who: Who;
  waits: boolean;
  page: ReturnType<typeof keptWords>;
  here: ReturnType<typeof lentHere>;
  /** A program of its own gets this computer ready to be lent, and nothing is offered yet. */
  gets_ready?: true;
  /** This computer's system by its name. */
  computer: string;
  /** The words that lend this computer. Null: it cannot be lent, as far as its files say. */
  lend: readonly string[] | null;
  /** Why it cannot, in one sentence. Null: it can, or this release lends no computer. */
  shut: string | null;
  warning?: string | null;
  /** What a run on their own GPU needs, in one sentence, where this computer has it not. */
  needs: string | null;
}
const read = <T, U>(does: () => T, or: U): T | U => { try { return does(); } catch { return or; } };

export function factsHere(env: Record<string, string | undefined> = process.env, now = Date.now(), here = systemHere(undefined, env)): Facts {
  const { who, saved } = whoHere(env), line = lendLine(), shut = line === null ? null : shutHere(here);
  return {
    who, waits: !env.RIGHTNOW_TOKEN && signInWaits(env), page: typeof who === "object" && saved ? read(() => keptWords(keepOnDisk(env).read(), saved.id, now), null) : null,
    here: read(() => lentHere(env), null), ...(read(() => getsReady(env), false) && { gets_ready: true as const }), computer: here.inWindows || here.system === "wsl" ? SAYS.in_windows : nameOf(here.system),
    lend: line !== null && shut === null ? line.split(" ").slice(1) : null,
    shut: shut === null ? null : shut === "no_gpu" ? SAYS.no_gpu : shut.reason.startsWith("root_") ? shut.says.join(" ") : shut.says[0]!,
    ...(line !== null && shut === null && { warning: ownCommand()?.wallBefore(env, here) ?? null }), needs: line === null ? null : here.inWindows && shut === "no_gpu" ? WSL_UNREAD : needsHere(shut),
  };
}

const row = (name: string, says: string): string => `  ${name.padEnd(12)}${says}`;
/** The row of what stands on this computer, or none. */
function hereRows({ here, gets_ready }: Facts): string[] {
  const till = (says: (at: string) => string): string => (here?.until ? says(here.until) : "");
  if (!here) return gets_ready ? [row(SAYS.offered, SAYS.gets_ready)] : [];
  return [here.what === "offer" ? row(SAYS.offered, here.works ? (here.away ?? (here.itself ? SAYS.itself : SAYS.offer_works)) + till(SAYS.until) : SAYS.offer_waits)
    : row(SAYS.run_here, here.what === "unread" ? SAYS.run_unread : here.works ? (here.away ?? (here.itself ? SAYS.itself : SAYS.run_works)) + till(SAYS.lent) : here.stopped ? SAYS.run_stopped : SAYS.run_waits), ...(here.to ? [row(SAYS.lent_to, `the workspace ${here.to}`)] : [])];
}
/** The lines that stand before anything is waited for. */
export function homeHead(f: Facts): string[] {
  return [SAYS.name, ...(f.who === "signed_out" ? ["", ...SAYS.about] : []), "",
    f.who === "token" ? row(SAYS.sign_in, SAYS.token) : f.who === "kit_key" ? row(SAYS.sign_in, SAYS.kit_key) : row(SAYS.workspace, typeof f.who === "object" ? f.who.workspace : SAYS[f.who]),
    ...(f.waits ? [row(SAYS.sign_in, SAYS.waits)] : []),
    ...(f.page ? [row(SAYS.start_page, SAYS.page(f.page.model))] : []),
    ...hereRows(f),
    row(SAYS.computer, f.computer)];
}

/** One entry. `asks`: its line needs words of the person's, so they are asked for them first. */
export interface HomeEntry extends Entry { argv: readonly string[]; asks?: true; /** It ends an offer that no run has, and never a run. */ unused?: true }
/** Whether a run could take this computer's GPUs now: it can be lent, and nothing stands on it yet. */
const free = (f: Facts): boolean => f.lend !== null && f.here === null && !f.gets_ready;
/** Whether a program of its own lends this computer, or is about to, and no run has it. Only that is taken back from this list. */
const unused = ({ here, gets_ready }: Facts): boolean => (here === null ? gets_ready === true : here.works && here.itself === true && here.what === "offer" && !here.away);
/**
 * What can be done from here, the likeliest first: what already waits for this person, then what they came for, then the rest.
 * Only what works on this computer and with this sign-in. Nothing that ends a run, stops, or signs out is ever offered. An offer
 * that no run took and no window holds can be taken back here, since there is no window in which a key press would do it.
 */
export function homeEntries(f: Facts): HomeEntry[] {
  const { here, lend } = f, mine = typeof f.who === "object" || f.who === "unread";
  const help: HomeEntry = { label: SAYS.help, argv: ["--help"] }, catalog: HomeEntry = { label: SAYS.catalog, argv: ["catalog"] }, runs: HomeEntry = { label: SAYS.runs, argv: ["runs"] }, agent: HomeEntry = { label: SAYS.agent, argv: ["setup"] };
  if (f.who === "kit_key") return [{ label: SAYS.whose, argv: ["whoami"] }, catalog, help];
  if (f.who === "token") return [runs, catalog, agent, help];
  return [
    ...(f.waits ? [{ label: SAYS.finish, argv: ["login"] }] : []),
    ...(mine && lend && here && !here.works && here.what !== "unread" ? [{ label: here.what === "run" ? SAYS.go_on_run : SAYS.go_on_offer, argv: lend }] : []),
    ...(mine && here?.works && here.run ? [{ label: SAYS.follow, argv: ["run", here.run, "--watch"] }] : []),
    ...(f.page ? [{ label: SAYS.back, argv: f.page.argv }] : []),
    ...(unused(f) ? [{ label: SAYS.take_back, argv: ["connect", "--stop"], unused: true as const }] : []),
    // It signs in on its way, so nobody has to do that first.
    { label: SAYS.optimize, argv: ["optimize", "ORG/NAME", "--gpu", free(f) ? "here" : "KIND"], asks: true },
    ...(mine ? [runs] : [...(f.waits ? [] : [{ label: SAYS.login, argv: ["login"] }]), catalog]),
    ...(mine && lend && free(f) ? [{ label: SAYS.lend, argv: lend }] : []),
    agent, help,
  ];
}

/** What the screen is drawn on, and what it reads: a test gives its own. */
type Drawn = Partial<Pick<PickList, "env" | "input" | "term" | "idleMs" | "deafMs">>;
export interface HomeDeps extends Drawn {
  facts?: Facts;
  /** The same, read anew. */
  latest?: () => Facts;
  gpu?: () => Promise<GpuRead>;
  /** One of this CLI's own commands, by its words. */
  run?: (argv: readonly string[], io: Io) => Promise<Result>;
}
/** `name`: "2x" and the chip's own name, or null where none was read. `busy`: something uses one of them, which may be their own server. */
interface GpuRead { name: string | null; note: string; cards?: string[]; hint?: string; busy?: boolean; /** What rightnow connect refuses this computer for now, with the step. */ refuses?: string; /** Where none was read: the step that rightnow doctor and rightnow connect give for it. */ step?: string }

/** The GPUs as rightnow doctor names them. */
async function gpuHere(): Promise<GpuRead> {
  const r = { os: process.platform, ...await readGpus() };
  // From files, once the GPU is known: no program is started for it.
  const [refuses] = await ownRefusesToday(process.env, r.gpu);
  const { gpu, gpus } = r, cards = gpu?.mixed ? gpuList(gpu) : null;
  const why = refuses?.says ?? (gpu && allWorking(gpu, gpus) ? NONE_FREE : undefined);
  const hint = !why ? doctorCounts(gpu, true, gpus).hint : undefined;
  return { name: gpu && (gpu.mixed ? `${gpu.count} GPUs` : `${gpu.count}x ${gpu.name}`), note: gpuNote(r, true),
    ...(cards && { cards: gpuLines(cards) }), hint, busy: !hint && gpus?.some(g => g.busy) === true, refuses: why, step: gpu ? undefined : unreadAdvice(r)?.[1] };
}
/** How long a terminal that draws nothing twice waits for the GPUs, whose row could not be filled in later. */
const GPU_WAIT_MS = 3_000;

/**
 * What `rightnow optimize` needs to know, asked in its order: the model, the GPU, and on the person's own GPU who the run is
 * for. An answer starts nothing and pays nothing. It gives back the whole line, or null for the list again, or the exit code.
 */
async function askOrder(io: Io, f: Facts, gpu: GpuRead | null, say: (...lines: string[]) => void, run: NonNullable<HomeDeps["run"]>, how: Drawn): Promise<readonly string[] | number | null> {
  const term = how.term, leaves = (p: Exclude<Picked, number>, ...lines: string[]): number => {
    if (p === "unanswered") say("", SAYS.unanswered, ...lines.map(SAYS.go_on));
    return p === "stopped" || p === "unanswered" ? EXIT.stopped : EXIT.ok;
  };
  say("", SAYS.which_model);
  let model: ReturnType<typeof modelOfLink> = null;
  while (model === null) {
    const said = await typedLine(how.input, term && drawnOn(term));
    if (said === null) return EXIT.stopped;
    if (said === "") return null;
    model = modelOfLink(said) ?? (isModelId(said) ? { model: said } : null);
    if (model === null) say(SAYS.no_model);
  }
  // The line that comes of it names the model alone, so what the link said besides is said here.
  if (model.left_out) say(BRANCH_LEFT_OUT);

  // Asked for only now, and as rightnow catalog asks for it: with the sign-in that is saved, or without one.
  const line = liveLine(io, { ...(how.env && { env: how.env }), ...(term && { term }) });
  line.set(sign => `${sign} ${SAYS.reads_kinds}`);
  const kinds = await run(["catalog"], { ...io, out: () => undefined, err: () => undefined }).then(r => kindsOf(r.data), () => null).finally(() => line.stop());
  const wordsFor = (command: string, kind: string): string[] => [command, model.model, "--gpu", kind, ...(model.revision ? ["--revision", model.revision] : [])], ours = kinds?.ours ?? [];
  const here: Choice[] = free(f) ? [{ kind: "here", label: SAYS.this_one(gpu?.name ?? null), part: "--gpu here", own: "" }] : [];
  // A GPU of their own that is not in this computer is lent from the one it is in, so what is typed there is shown. Where no run starts on any GPU of theirs either, that would lead to a no.
  const other: Choice[] = lendLine() !== null && (kinds === null || here.length + ours.length + kinds.theirs.length > 0) ? [{ kind: "here", label: SAYS.other_computer, own: "", there: true }] : [];
  const choices = [...here, ...ours.map((kind): Choice => ({ kind, label: `RightNow's GPU: ${gpuName(kind)}`, part: `--gpu ${kind}` })), ...other];
  if (kinds && choices.length === 0) say("", SAYS.none_ours);
  // Nothing to choose from. The model that they typed stays in the line to go on with, and the whole list is not printed over it.
  if (choices.length === 0 && kinds) { say(SAYS.see_kinds(lineFor(["catalog"])), SAYS.ask_one(lineFor(wordsFor("check", "KIND")))); return EXIT.ok; }
  // No list came: the command that reads it says itself what is wrong.
  if (kinds === null && here.length === 0) { say("", SAYS.go_on(lineFor(wordsFor("optimize", "KIND")))); return ["catalog"]; }
  const at = await pick(io, { ...how, title: SAYS.which_gpu, note: kinds === null ? SAYS.no_kinds : f.needs ?? f.shut, entries: choices, signal: io.signal });
  if (typeof at !== "number") return leaves(at, lineFor(wordsFor("optimize", here.length ? "here" : "KIND")));
  const { kind, own, there } = choices[at]!, words = wordsFor("optimize", kind);
  if (own !== undefined) {
    // The price depends on it, and the check's own card names that.
    const who = await pick(io, { ...how, title: SAYS.who_for, note: SAYS.depends, open: true, entries: [{ label: SAYS.for_me, part: "--personal" }, { label: SAYS.for_company }], signal: io.signal });
    if (typeof who !== "number") return leaves(who, ...(there ? [] : [`${lineFor(words)} --personal`, lineFor(words)]));
    if (who === 0) words.push("--personal");
  }
  // Nothing more happens here: the sign-in, the check, the yes to lend and the Start page are asked for on that computer.
  if (there) {
    const needs = ownNeeds();
    say("", rootCanLend() ? "On that computer" : SAYS.there, "", ...linesThere(...words).map(line => `  ${line}`), "", ...[LENT_ELSE, needs, SAYS.there_needs].flatMap(s => (s ? [fitHint(s, 78)] : [])));
    return EXIT.ok;
  }
  // Their own number before ours. Only offered: the check goes on, and nothing of theirs is looked for or measured here.
  if (kind === "here" && gpu?.busy) say("", ...fitHint(SAYS.measure, 78).split("\n"), `  ${lineFor(["bench", "--url", "http://127.0.0.1:8000", "--model", model.model])}`);
  say("", SAYS.same_as(lineFor(words)));
  return words;
}
const drawnOn = (term: LiveTerminal): NodeJS.WritableStream => new Writable({ write: (chunk, _how, done) => { term.write(String(chunk)); done(); } });
/** One GPU to order for. `own`: it is the person's, so it is asked who the run is for. `there`: it is in another computer. */
interface Choice extends Entry { kind: string; own?: ""; there?: true }
/**
 * The kinds of the catalog that a run can be ordered on, on RightNow's GPUs and on the person's own: one that says of itself
 * that nothing starts on it today is no choice. Null where no list came, which is not the same as a list with nothing open.
 */
const kindsOf = (data: unknown): { ours: string[]; theirs: string[] } | null => {
  const gpus = (data as { gpus?: { kind: string; open_counts?: number[]; own_today?: boolean }[] }).gpus ?? [], named = (some: typeof gpus): string[] => some.map(g => g.kind);
  return gpus.length > 0 ? { ours: named(gpus.filter(g => g.open_counts === undefined || g.open_counts.length > 0)), theirs: named(gpus.filter(g => g.own_today === true)) } : null;
};

/**
 * `rightnow` alone, typed by a person at their own terminal: what stands here, and a list of what they can do next. Nothing is
 * sent before a pick, and no pick is a yes to anything. It gives back the words of the command that was picked, which then runs
 * exactly as if it had been typed, or the exit code where none was. A pipe, --json and a coding agent never come here (main.ts).
 */
export async function homeHere(io: Io, d: HomeDeps = {}): Promise<readonly string[] | number> {
  const { facts, gpu: reads = gpuHere, run = inProcess(find), latest = () => facts ?? factsHere(how.env), ...how } = d;
  let f = facts ?? factsHere(how.env);
  const fits = (lines: readonly string[]): string[] => narrowed(lines.join("\n"), io.tty?.errColumns).split("\n"), say = (...lines: string[]): void => io.err(fits(lines).join("\n") + "\n");
  say(...homeHead(f));
  let gpu: GpuRead | null = null;
  const late = reads().then(read => { gpu = read; }, () => { gpu = { name: null, note: SAYS.gpu_unread }; });
  // Whether it can be lent is said from the files, and from the same read of the GPU that fills its row. A run or an offer that stands here has its own row.
  const lendRows = (says: string): string[] => fitHint(says, 64).split("\n").map((line, i) => row(i ? "" : SAYS.can_lend, line));
  const lent = (g: GpuRead | null): string[] => f.lend === null || f.here !== null || f.gets_ready ? [] : lendRows(g === null ? SAYS.reading : g.refuses ?? (g.name ? [f.warning ?? SAYS.can, g.hint].filter(Boolean).join(" ") : g.step ?? "check with rightnow doctor"));
  const cannot = f.lend ? [] : [row(SAYS.from_here, SAYS.works)];
  if (!motionOn(io, how.env, how.term)) await Promise.race([late, Bun.sleep(GPU_WAIT_MS)]);
  let entries = homeEntries(f);
  const gpuRows = (g: GpuRead): string[] => [row(SAYS.gpu, g.name ? `${g.name}, ${g.note}` : g.note), ...(g.cards ?? []).map(line => row("", line))];
  // One that was not read by the end is left out: it would say "reading" for ever.
  const above = (ends: boolean): string[] => (ends ? fits([...(gpu === null ? [] : gpuRows(gpu)), ...(gpu === null && f.lend ? [] : lent(gpu)), ...cannot]) : [...(gpu === null ? [row(SAYS.gpu, SAYS.reading)] : gpuRows(gpu)), ...lent(gpu), ...cannot]);
  // Whoever comes back to the list has those rows above it already.
  for (let again = false; ; again = true) {
    const p = await pick(io, { ...how, title: SAYS.title, entries, signal: io.signal, ...(!again && { late, above }) });
    if (p === "unanswered") say("", SAYS.unanswered, SAYS.again(lineFor([])));
    if (typeof p !== "number") return p === "stopped" || p === "unanswered" ? EXIT.stopped : EXIT.ok;
    const { argv, asks, unused: takes } = entries[p]!;
    // The list can have stood here for a while. A run that somebody pays for since then ends only by its own typed line.
    if (takes && !unused(f = latest())) {
      entries = homeEntries(f);
      say("", SAYS.changed, ...(hereRows(f).length ? hereRows(f) : [row(SAYS.computer, SAYS.nothing_here)]));
      continue;
    }
    TAKES_UNUSED.picked = takes === true;
    const words = asks ? await askOrder(io, f, gpu, say, run, how) : argv;
    if (words === null) continue;
    if (typeof words !== "number") say("");
    return words;
  }
}
