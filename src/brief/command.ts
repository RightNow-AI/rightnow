import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { utcTime } from "../api/client.ts";
import { authed, current, type Session } from "../auth/session.ts";
import { API_KEY_ENV_PARAM, engineKey } from "../bench/bench.ts";
import type { Command } from "../commands.ts";
import { bool, num, only, str, type Parsed } from "../core/args.ts";
import { whenHere } from "../core/clock.ts";
import { CliError, usage } from "../core/errors.ts";
import { outFile, pathArg, writeOutFile } from "../core/files.ts";
import { fitHint, nextLine, nextStep, typedAgain, type Io, type Result } from "../core/output.ts";
import { checkedWorkspaceId, expectedWorkspace, pinOf, SLUG } from "../core/read-workspace.ts";
import { marks, rows } from "../core/style.ts";
import { typedSlug } from "../core/workspace-words.ts";
import { isModelId } from "../machine/hf.ts";
import { GPU_KIND, MAX_GPUS } from "../one-job.ts";
import { upstreamBase } from "../trace/record.ts";
import { beforeOurs, forgetBefore, noteBefore } from "./asked.ts";
import { briefSha, briefText, check, complete, FORM, handed, LOCAL_BYTES, localBrief, localText, lookFor, modelSha, newBrief, put, readBrief, saidLoad, sayOf, valueOf, type Brief, type Fact, type LocalBrief } from "./form.ts";
import { flagsOf, propose, type Evidence } from "./order.ts";
import { SENDING_OPEN, sentText } from "./sent.ts";
import { readsStartLines } from "./server.ts";

/**
 * `rightnow brief`: what the buyer's own server does today, as one short form of numbers. It asks first, writes the form into
 * a file and shows it whole, and only then, by a second yes, sends exactly that file. The run then measures at their load, and
 * its result stands beside their numbers. Every fact, its bounds and its question are the form's (brief.json), never this file's.
 */

export { SENDING_OPEN };
const NOT_YET = "RightNow does not take the whole file";

/** What a server says of itself. Null: it was looked for and not found. */
export interface Seen { engine: string | null; version: string | null; loaded: string | null; packed?: string | null; open_usual: number | null; prompt: [number, number] | null; answer: [number, number] | null; longest: number | null; days: number | null;
  requests?: number | null; up_s?: number | null;
  order?: { of: string | null; multiple?: boolean; evidence: Evidence } }
export interface SpeedRow { open: number; first_us?: [number, number]; word_us?: [number, number]; whole_us: [number, number] }
/** The loads that were measured, and those of which nothing is written, each with one closed word for why. */
export interface Speed { rows: SpeedRow[]; dropped: { open: number; why: string }[]; /** Rows that stand on fewer answers than usual. Said beside the form, no part of it. */ few?: { open: number; answers: number }[]; texts: "people" | "made" }
export interface BriefDeps {
  read: (url: string, o: { signal?: AbortSignal; apiKey?: string; observe?: boolean }) => Promise<Seen>;
  /** As long as theirs are: a server is asked with prompts and answers of the lengths that were read or said. */
  speed: (url: string, o: { loads: number[]; minutes: number; prompt?: [number, number] | null; answer?: [number, number] | null; signal?: AbortSignal; apiKey?: string }) => Promise<Speed>;
  session?: () => Promise<Session>;
  cwd?: string;
  /** What this machine is, and where it keeps its notes. */ platform?: string; env?: Record<string, string | undefined>;
  sending?: boolean;
}

const FILE = "rightnow-brief.json", MINUTES = 7;
/** Facts that a program alone can say, or that follow from the others: nobody types them. */
const BY_PROGRAM: ReadonlySet<string> = new Set(["today", "today_texts", "known"]);
const refused = (reason: string, message: string, hint: string, data: Record<string, unknown> = {}): CliError => new CliError("brief_refused", message, "refused", hint, { data: { reason, ...data } });

/** `traffic.open_peak=24; uses=chat,tools`: what the person said, fact by fact, in the form's own names. */
export function toldOf(text: string): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const part of text.split(";").map(x => x.trim()).filter(Boolean)) {
    const at = part.indexOf("="), name = part.slice(0, at < 0 ? undefined : at).trim(), said = at < 0 ? "" : part.slice(at + 1).trim(), fact = FORM.facts.find(f => f.fact === name);
    if (!fact || BY_PROGRAM.has(name)) throw usage(`--say has a fact that is not one of the form.`, `The facts are ${FORM.facts.map(f => f.fact).filter(f => !BY_PROGRAM.has(f)).join(", ")}. Write FACT=VALUE, and a semicolon between two.`);
    if (out.has(name)) throw usage(`--say names ${name} twice.`, "Say each fact once.");
    if (said === "") throw usage(`--say gives no value for ${name}.`, `Write ${name}=VALUE, or ${name}=null where nobody can say it.`);
    const parts = said === "none" ? [] : said.split(",").map(x => x.trim());
    out.set(name, said === "null" ? null : fact.type === "whole" ? Number(said) : fact.type === "lengths" ? parts.map(Number) : fact.type === "some" ? parts : said);
  }
  return out;
}

/** Which version it is and how it holds the model goes with the engine, and is never taken from another one. */
const OF_ENGINE: ReadonlySet<string> = new Set(["server.version", "model.loaded", "model.packed"]);
const ENGINE = "server.engine", TRAFFIC = (fact: string): boolean => fact.startsWith("traffic.");
const KNOWN = Object.entries(FORM.facts.find(f => f.fact === "known")!.of as Record<string, string>);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const list = (some: readonly { open: number }[]): string => some.map(r => n(r.open)).join(", ");
/** The loads that the form asks for, as far as their numbers are known: one request, the usual number and the most. */
const loadsOf = (brief: Brief): number[] => [...new Set([1, ...CROWD.map(f => valueOf(brief, f).value)])].filter((x): x is number => typeof x === "number").sort((a, b) => a - b);

/**
 * The brief from what a program saw, what the person said, and the file that is there already. The person's word stands over
 * what was read. What the file holds stays: only a number that was measured is read anew, and never one that its measured times
 * stand on. Whatever changes or is left out is said, so nothing goes without a word. The brief is as it was given: check() has
 * to see each value before handed() leaves out those that do not fit.
 */
function briefOf(seen: Seen | null, told: ReadonlyMap<string, unknown>, old: Brief | null, bench: boolean, speed: Speed | null): { brief: Brief; says: string[]; read: ReadonlySet<string> } {
  const brief: Brief = { schema: FORM.schema }, says: string[] = [], read = new Set<string>(), known: Record<string, string> = {};
  const had = (fact: string): unknown => old === null ? null : valueOf(old, fact).value, knew = (had("known") ?? {}) as Record<string, string>, rows = (had("today") ?? []) as SpeedRow[];
  const engine = told.has(ENGINE) ? told.get(ENGINE) : had(ENGINE) ?? seen?.engine ?? null, other = seen?.engine != null && engine !== null && engine !== seen.engine;
  const theirs: Record<string, unknown> = seen === null ? {} : { [ENGINE]: seen.engine, ...(!other && { "server.version": seen.version, "model.loaded": seen.loaded, "model.packed": seen.packed }),
    "traffic.open_usual": seen.open_usual, "traffic.prompt": seen.prompt, "traffic.answer": seen.answer, "traffic.longest": seen.longest, "traffic.days": seen.days };
  if (other) says.push(`The server calls itself ${seen!.engine}, and this form names another engine. So its version and how it holds the model were not taken from the server.`);
  /** A number without a mark of its own goes with the others of the traffic: told where none of them was measured. */
  const wasTold = (fact: string): boolean => { const mark = KNOWN.find(([, f]) => f === fact)?.[0]; return mark !== undefined ? knew[mark] === "told" : !KNOWN.some(([k, f]) => TRAFFIC(f) && knew[k] === "measured"); };
  for (const f of FORM.facts.filter(x => !BY_PROGRAM.has(x.fact))) {
    const name = f.fact, there = had(name), before = OF_ENGINE.has(name) && engine !== had(ENGINE) ? null : there, now = theirs[name] ?? null, rest = rows.length > 0 && !bench && TRAFFIC(name);
    const keeps = rest || (before !== null && (!TRAFFIC(name) || wasTold(name))), value = told.has(name) ? told.get(name) : keeps ? before : now ?? before;
    if (!told.has(name) && !keeps && now !== null) read.add(name);
    if (!f.may_lack || told.has(name) || value !== null) put(brief, name, value);
    const mark = KNOWN.find(([, x]) => x === name)?.[0];
    if (mark && value !== null) known[mark] = told.has(name) ? "told" : read.has(name) ? "measured" : knew[mark] ?? "told";
    if (told.has(name)) continue;
    if (there !== null && !same(there, value)) says.push(`The file had ${shownAs(f, there)} as "${labelOf(name)}". Now it is ${value === null ? "not known" : shownAs(f, value)}.`);
    else if (before !== null && now !== null && !TRAFFIC(name) && name !== ENGINE && !same(before, now)) says.push(`The server says ${shownAs(f, now)} as "${labelOf(name)}", and the file keeps ${shownAs(f, before)}. If that changed, say it with --say.`);
  }
  // The times measured now, and the earlier ones of every load that has none now and is still one of the loads.
  const fresh = speed?.rows ?? [], loads = loadsOf(brief), alike = (r: SpeedRow): boolean => fresh.every(x => "word_us" in x === "word_us" in r), again = (r: SpeedRow): boolean => fresh.some(x => x.open === r.open);
  const stay = !bench ? rows : speed ? rows.filter(r => !again(r) && loads.includes(r.open) && alike(r)) : [], today = [...fresh, ...stay].sort((a, b) => a.open - b.open);
  put(brief, "today", today.length ? today : null);
  if (today.length) { put(brief, "today_texts", fresh.length ? speed!.texts : had("today_texts")); known.today = "measured"; }
  if (stay.length) says.push(`The times with ${list(stay)} open are from an earlier measurement and stay in the file.${bench ? "" : " The traffic in it stays as it was then. To read the server anew, name a new file with --out."}`);
  if (bench && speed) {
    const replaced = rows.filter(again), gone = rows.filter(r => !again(r) && !stay.includes(r));
    if (replaced.length) says.push(`The new times with ${list(replaced)} open stand in place of the earlier ones.`);
    if (gone.length) says.push(`The earlier times with ${list(gone)} open are left out, because they do not go with the new ones.`);
  }
  put(brief, "known", Object.keys(known).length ? known : null);
  return { brief, says, read };
}

export const LABELS: Readonly<Record<string, string>> = { "server.engine": "runs on", "server.version": "version", "model.loaded": "loaded as", "model.packed": "packed as", "traffic.open_usual": "open at once, usually", "traffic.open_peak": "open at once, at most", "traffic.prompt": "prompt, tokens",
  "traffic.answer": "answer, tokens", "traffic.longest": "longest, tokens", "traffic.days": "seen over, days", uses: "your code uses", today_texts: "asked with" };
const n = (v: number): string => v.toLocaleString("en-US");
const two = (v: unknown): string => Array.isArray(v) ? `${n(v[0] as number)} for half of them, ${n(v[1] as number)} for 95 of 100` : "";
/** One value of the form in words, and the name that a person reads beside it. */
const shownAs = (f: Fact, value: unknown): string => f.type === "lengths" ? two(value) : Array.isArray(value) ? value.join(", ") || "nothing of these" : typeof value === "number" ? n(value) : String(value);
const labelOf = (fact: string): string => LABELS[fact] ?? fact;
const ms = (us: number): string => us >= 1_000_000 ? `${n(us / 1_000_000)} s` : `${n(us / 1000)} ms`;
/** The whole form as a person reads it: every fact that stands in it, and what is taken where nobody could say. One without a label of its own stands under its name, never left out. */
export function briefRows(brief: Brief): [string, string][] {
  const assumed = new Map(complete(brief)[1].map(a => [a.fact, a.says]));
  const said = (f: Fact): string | null => {
    const { there, value } = valueOf(brief, f.fact);
    if (value === null) return assumed.has(f.fact) && (there || f.may_lack) ? `not known. We take: ${assumed.get(f.fact)}` : null;
    if (f.fact === "today") return null;
    return shownAs(f, value);
  };
  const out: [string, string][] = FORM.facts.filter(f => f.fact !== "known").flatMap(f => { const s = said(f); return s === null ? [] : [[labelOf(f.fact), s] as [string, string]]; });
  const today = valueOf(brief, "today").value;
  for (const r of Array.isArray(today) ? today as SpeedRow[] : []) {
    const times = ([["first word", r.first_us], ["each word after", r.word_us], ["whole answer", r.whole_us]] as const).flatMap(([what, t]) => t ? [`${what} ${ms(t[0])} for half, ${ms(t[1])} for 95 of 100`] : []);
    out.push([`today, ${n(r.open)} open`, times.join(". ")]);
  }
  const known = valueOf(brief, "known").value;
  if (known !== null) out.push(["known by", Object.entries(known as Record<string, string>).map(([k, v]) => `${k.replaceAll("_", " ")} ${v}`).join(", ")]);
  return out;
}

const inMinutes = (m: number): string => `${m} minute${m === 1 ? "" : "s"}`;
interface Workspace { id: string; slug: string | null }
const nameOf = (w: Workspace): string => typedSlug(w.slug) === undefined ? w.id : `${w.slug} (${w.id})`;
/** The question holds every number itself, so whoever says yes to it has them all in front of them. */
const SEND_ASK = (file: string, to: Workspace, shown: readonly [string, string][]): string => `May I send RightNow these numbers about your server, into the workspace ${nameOf(to)}?\n${shown.map(([name, says]) => `  ${name}: ${says}`).join("\n")}\nThat is all of it. I would send exactly the file ${file}, as you just read it: numbers and words from a fixed list. No prompt, no answer, no address and no name is in it, and nothing in it is named after your computer, your files or the people who use your server. If one number changes, I ask you again. Your run then measures at your load, and its result shows your server beside it. RightNow deletes the file within 24 hours if no run starts with it, and otherwise 28 days after that run has ended. The load and the lengths that your run was measured with stay with the order.`;

function lookQuestion(url: string | undefined, bench: { most: number; minutes: number } | null, lines: boolean, open: boolean): string {
  return `May I look at ${url === undefined ? "how your model is served today" : `the server that runs your model today, at ${url},`} and write its numbers into a file on this computer? I read which engine it is, how many requests are open at once, and how long prompts and answers are. I read no prompt and no answer. ` +
    (url && !open ? "I sample the counters for up to 20 seconds to suggest order settings. " : "") +
    (lines ? "I also look through the start lines of the programs on this computer to see how the server was started, and keep none of them. " : "") +
    (bench ? `Then I measure how fast it answers: I ask it with made-up requests for up to ${inMinutes(bench.minutes)}, at most ${bench.most} at once. That puts load on it, and people who use it then can feel that. ` : "") +
    (open ? "Nothing leaves this computer now. You read the whole file first, and it is sent only after another yes of yours."
      : "The file stays on this computer. You can preview the suggested settings before sharing them.");
}

/** What a server's page never says for sure, and what decides most: so it is asked with the first question, not after it. */
const CROWD = ["traffic.open_usual", "traffic.open_peak"];
const crowdQuestion = (told: ReadonlyMap<string, unknown>): string | null => CROWD.every(f => told.has(f)) ? null
  : "And one question that you can answer better than a program: how many requests are open at the same moment, usually and at the busiest? In other words, how many people or programs ask at once.";
/** For an agent that wants to know, before it runs this, what it touches. */
const opensOf = (url: string | undefined, bench: boolean, lines: boolean): string => url === undefined ? "Nothing but the file that it writes: it puts down what --say says."
  : `Only ${url}: it reads the server's own pages there${bench ? ", and with --bench it asks the model there" : ""}. No other address.` +
    (lines ? " On this computer it also reads the start lines of the programs that run, to see how the server was started." : "") +
    (bench ? " It notes in your cache folder what it read before it measured, so that its own requests are never taken for yours." : "");

/** From how much the lengths come. A number from one busy minute is no picture of a week, and the person hears that. */
export function seenWords(seen: Seen | null): string | null {
  if (!seen || !seen.requests || (seen.prompt === null && seen.answer === null)) return null;
  const s = seen.up_s ?? null, span = s === null ? null : s < 5400 ? `${n(Math.max(1, Math.round(s / 60)))} minute${Math.round(s / 60) > 1 ? "s" : ""}` : s < 172_800 ? `${n(Math.round(s / 3600))} hours` : `${n(Math.round(s / 86_400))} days`;
  return `The lengths come from ${n(seen.requests)} request${seen.requests === 1 ? "" : "s"}${span === null ? "" : ` in the ${span} since the server started`}.${s !== null && s < 86_400 ? " That is less than a day, so run this again after a usual week if you can." : ""}`;
}

/** The facts that nobody could say yet, with the form's own question and where to look. */
const openFacts = (brief: Brief) => complete(brief)[1].filter(a => !BY_PROGRAM.has(a.fact)).map(a => FORM.facts.find(f => f.fact === a.fact)!)
  .map(f => ({ fact: f.fact, asks: f.asks, ...(f.hint && { hint: f.hint }), find: lookFor(f) }));

/** The model and the GPUs that the person named, for the line of the check. Nothing is read or sent for them here. */
function setupOf(p: Parsed): { model?: string; gpu?: string; count?: number } {
  const model = str(p, "model"), gpu = str(p, "gpu"), count = num(p, "count", 1, MAX_GPUS);
  if (model !== undefined && (model.length > 193 || !isModelId(model))) throw usage("--model takes the model's repository as ORG/NAME.");
  if (gpu !== undefined && !GPU_KIND.test(gpu) || count !== undefined && (!gpu || !Number.isInteger(count))) throw usage("For the preview, give --gpu KIND and a whole --count N.");
  return { model, gpu, count };
}

async function write(p: Parsed, io: Io, d: BriefDeps, sending: boolean): Promise<Result> {
  const { model, gpu, count } = setupOf(p);
  const at = str(p, "url"), url = at === undefined ? undefined : upstreamBase(at, "--url").replace(/\/v1\/?$/u, ""), told = toldOf(str(p, "say") ?? ""), bench = bool(p, "bench"), most = num(p, "most-open", 1, 1024), minutes = num(p, "minutes", 1, MINUTES) ?? MINUTES;
  const id = expectedWorkspace(p), slug = pinOf(p), to: Workspace | null = id === undefined ? null : { id, slug };
  if (slug !== null && id === undefined) throw usage("--workspace goes with --workspace-id.", "Both stand in rightnow whoami --json. Nothing was read.");
  if (bench && url === undefined) throw usage("--bench needs --url with the server to measure.", "Nothing was read.");
  if (bench && most === undefined) throw usage("--bench needs --most-open: the most requests at once that the person allowed.", "Ask the person first: rightnow brief --dry-run --bench --most-open N. Nothing was asked of the server.");
  if (!bench && (p.flags.has("most-open") || p.flags.has("minutes"))) throw usage("--most-open and --minutes go with --bench.");
  const named = resolve(d.cwd ?? process.cwd(), pathArg(str(p, "out") ?? FILE));
  if (url === undefined && !told.has(ENGINE) && (bool(p, "dry-run") || !there(named))) throw usage("Name the server with --url, or say what runs the model with --say \"server.engine=...\".", "For a model inside your own program: --say \"server.engine=library\". Nothing was read.");
  if (bool(p, "dry-run")) {
    const lines = url !== undefined && readsStartLines(url, d.platform), opens = opensOf(url, bench, lines), ask = lookQuestion(url, bench ? { most: most!, minutes } : null, lines, sending);
    const crowd = url && !sending ? null : crowdQuestion(told);
    return { command: "brief", ifYes: typedAgain(p, { "dry-run": undefined }), data: { state: "question", ask, ...(crowd && { ask_too: crowd }), opens, sent: false,
      next_step: "Show the person data.ask word for word" + (crowd ? ", with data.ask_too in the same message," : "") + " and wait. After the yes, run data.if_yes" + (crowd ? " with --say \"traffic.open_usual=N; traffic.open_peak=N\" from their answer added. If they do not know, leave it out and never guess." : ".") +
        (bench ? ` It takes up to ${inMinutes(minutes)} and prints nothing until its end. Run it once, in the background or with a time limit above that, and never start it again without asking: the yes is for one measurement.` : "") },
      text: fitHint([ask, ...(crowd ? [crowd] : []), `What this opens: ${opens}`, "Nothing was read or sent."].join("\n"), 80) };
  }
  // The same file is written again as more is known, and starts from what stands in it. Another file of the person's is never replaced.
  const prior = standing(named);
  if (prior === "other") throw usage("--out names a file that is not one of rightnow brief's.", "Choose a new name. Nothing was read.");
  const old = prior?.brief ?? null, previous = prior?.local;
  if (previous && model && previous.of !== modelSha(model)) throw newBrief();
  // A tool call answers within a minute, and this takes several.
  if (bench && io.waitCapS !== undefined) throw refused("terminal", "Measuring the server takes minutes, longer than one tool call can wait.", "Nothing was read. Run the same thing in a shell: rightnow brief --url URL --bench --most-open N.");
  // Found out now, not after minutes of measuring.
  const file = outFile(named), { apiKey } = engineKey(p), key = apiKey === undefined ? {} : { apiKey };
  const page = url === undefined ? null : await d.read(url, { ...key, signal: io.signal, observe: !sending }), noted = page && beforeOurs(url!, page, d.env);
  // A server that counts nothing holds no repeats of ours either.
  const ours = noted?.repeats && page!.requests == null && page!.up_s == null && !page!.order?.evidence.timed ? null : noted, seen = page && { ...page, ...ours };
  const identified = page?.order?.of, of = model ? modelSha(model) : identified ?? previous?.of;
  // Its counts are of all its models together: true for the form, and no word about one model's order.
  const several = page?.order?.multiple === true;
  if (identified && identified !== of) throw refused("other_model", "The server and --model name different repositories.", "Check the server and model, then run rightnow brief again.");
  if (of && (previous && previous.of !== of || previous && page && !identified && !model || old && !previous && !sending && !several)) throw newBrief();
  // A total divided by uptime is an average. Use the busy median for the benchmark
  // too when it is available. Never treat our previous benchmark as customer traffic.
  // What an earlier brief read before our repeats came into the counts stays as well.
  const retained = previous && (!page || !bench && previous.bench !== null || ours?.repeats && previous.evidence.requests > 0) ? previous : undefined;
  const snapshot = retained ?? ours?.snapshot, live = page?.order?.evidence;
  const evidence: Evidence = (several ? undefined : snapshot?.evidence ?? (ours ? undefined : live)) ??
    { busy: [], lengths: [], timed: null, requests: 0, up: seen?.up_s ?? null };
  // A gauge measures the current load. Cumulative times and lengths can include
  // benchmark requests, so take those only from before the benchmark.
  if (!several && !retained && ours && live) evidence.busy = live.busy;
  const median = propose(evidence).proposals.find(x => x.flag === "usual-load");
  if (seen && median) seen.open_usual = Number(median.value);
  let made = briefOf(seen, told, old, bench, null), speed: Speed | null = null;
  const stopped = (): Result | null => {
    const stops = check(made.brief).filter(q => q.stops).map(q => ({ ...q, says: sayOf(q) }));
    if (!stops.length) return null;
    const nothing = `Nothing was ${bench && !speed ? "measured or " : ""}written.`, times = stops.some(q => q.fact === "today") ? " The times in the file were measured with other numbers of open requests. Keep those numbers, measure again with --bench after a new yes, or name a new file with --out." : "";
    return { command: "brief", data: { state: "incomplete", sent: false, problems: stops, open: openFacts(made.brief), next_step: `${nothing} Answer each problem from the project or ask the person, then run the same command again with --say "FACT=VALUE; FACT=VALUE". Never guess a number.${times}` },
      exit: "refused", exitMeans: `${nothing} data.problems says what to answer first.`,
      text: [`${marks().wait} The form is not complete yet. ${nothing}`, ...stops.map(q => `  ${q.says}`), ...(times ? [` ${times}`] : [])].join("\n") };
  };
  const first = stopped();
  if (first) return first;
  const missed: { open: number; why: string }[] = [], words: string[] = [];
  if (bench) {
    // One request, the usual number and the most: each load once, and none above what the person allowed.
    const loads = loadsOf(made.brief), asks = loads.filter(x => x <= most!), lengths = (name: string) => valueOf(made.brief, name).value as [number, number] | null;
    missed.push(...loads.filter(x => x > most!).map(open => ({ open, why: "more_than_you_allowed" })));
    const unknown = CROWD.flatMap((f, i) => valueOf(made.brief, f).value === null ? [["usually", "at the most"][i]!] : []);
    if (unknown.length) words.push(`Nobody could say how many requests are open at once ${unknown.join(" or ")}, so that was not measured.`);
    // Theirs is what was counted until now. From here on our own requests stand in the server's counts.
    const counts = ours === null && (page!.requests != null || page!.up_s != null);
    if (counts && !noteBefore(url!, { ...pick(page!), ...(!sending && { snapshot: { at: Date.now(), evidence } }) }, d.env)) {
      words.push("This computer could not keep a note of this measurement. So until the server starts again, do not read its lengths into another file: its counts hold these requests too.");
    }
    if (!io.json) io.err(`Measuring with ${asks.map(n).join(", ")} open at once, for ${inMinutes(minutes)} at the most. Ctrl-C stops it.`);
    try {
      speed = await d.speed(url!, { loads: asks, minutes, prompt: lengths("traffic.prompt"), answer: lengths("traffic.answer"), ...key, signal: io.signal });
    } catch (e) {
      // It never asked the server anything, so its counts are still theirs alone.
      if (counts && e instanceof CliError && e.code === "bench_failed") forgetBefore(url!, d.env);
      throw e;
    }
    missed.push(...speed.dropped);
    made = briefOf(seen, told, old, bench, speed);
    const last = stopped();
    if (last) return last;
  }
  const brief = handed(made.brief);
  const usual = valueOf(brief, "traffic.open_usual").value;
  const measured = speed?.rows.find(r => r.open === usual) ?? speed?.rows.find(r => r.open === 1);
  const benchAt = measured?.open ?? (!bench ? previous?.bench : null) ?? null;
  const row = (brief.today as SpeedRow[] | null)?.find(r => r.open === benchAt);
  const { proposals, gaps } = propose(evidence, several ? undefined : row, saidLoad(brief), !retained && ours?.repeats);
  if (several) gaps.splice(0, gaps.length, "This server counts several models together. Run this again with the one model on its own to get its settings.");
  const local = !sending && of && !several ? { brief, of, at: snapshot?.at ?? Date.now(), evidence, bench: benchAt } : null;
  const text = local ? localText(local) : briefText(brief), sha256 = briefSha(text);
  const preview = [`rightnow check ${model ?? "ORG/NAME"} --gpu ${gpu ?? "KIND"}`, gpu === "here" && count === undefined ? "" : `--count ${count ?? "N"}`, flagsOf(proposals), "--dry-run"].filter(Boolean).join(" ");
  if (!local && !several) gaps.push("To use --from-brief, make a new file with --model ORG/NAME.");
  try {
    // A file that somebody else put there meanwhile is theirs. The numbers then stand beside it.
    const now = standing(file);
    writeOutFile(file, text, { force: !!prior && now !== null && now !== "other" && now.sha256 === prior.sha256, keep: { noun: "form" } });
  } catch (e) {
    const kept = e instanceof CliError && typeof e.data?.file === "string" ? e.data.file : null;
    throw refused("not_written", "The file could not be written here.", kept ? `The numbers are kept in ${kept}. Nothing was sent.` : "The numbers are in error.data.brief. Name a new file with --out. Nothing was sent.", { brief, ...(kept && { file: kept }) });
  }
  const lengthsRead = made.read.has("traffic.prompt") || made.read.has("traffic.answer");
  const few = (speed?.few ?? []).map(x => `The times with ${n(x.open)} open come from ${n(x.answers)} answers, because more did not fit into the minutes.`);
  const unknown = ["traffic.prompt", "traffic.answer"].every(f => valueOf(brief, f).value === null);
  const shown = briefRows(brief), from = [lengthsRead ? seenWords(seen) : null, ours?.repeats ? REPEATS(ours.up_s !== null) : ours && (lengthsRead || unknown) ? OURS(lengthsRead) : null, ...few].filter(Boolean).join(" ") || null;
  const notes = [...words, ...made.says, ...check(made.brief).map(sayOf)], not_measured = missed.sort((a, b) => a.open - b.open);
  const ask = sending && to ? SEND_ASK(file, to, shown) : null, send = ask ? nextStep(["brief"], null, { send: file, sha256, model, gpu, count, workspace: slug ?? undefined, "workspace-id": id }) : sending ? nextStep(["whoami"], null) : null;
  const fill = "First try to answer data.open from the project, and ask the person for what is left. Add it with --say and the same --out: what stands in the file stays, so nothing has to be said or measured twice. Then show the person every row of data.shown, data.seen and data.notes";
  return { command: "brief", ...(send && { next: [send], ...(ask && { ifYes: send }) }),
    data: { state: "written", file, sha256, sent: false, brief, shown, ...(from && { seen: from }), ...(notes.length && { notes }), open: openFacts(brief), ...(not_measured.length && { not_measured }), ...(ask && { ask }),
      ...(!sending && { proposals, gaps, preview, reusable: !!local }),
      next_step: ask ? `${fill}, and ask data.ask word for word: it holds the same rows. Only after a yes run data.if_yes.`
        : sending ? `${fill}. Sending needs the workspace: with the person's permission run next, then the same command again with --workspace-id and --workspace. The question for the person comes with it.`
        : "Show data.shown, data.seen, data.notes, each proposal and each gap. The file stays here. " +
          (local ? "Preview the check with --from-brief and data.file. Typed settings win. Show the settings and ask data.ask before sharing." : "Use data.preview with the model and GPUs they named. Check the catalog first.") },
    text: [`${marks().done} Your server today, written to ${file}. Nothing was sent.`, ...(ask ? [] : rows(shown)), ...(from ? [`  ${from}`] : []), ...notes.map(x => `  ${x}`), ...not_measured.map(x => `  With ${n(x.open)} open nothing new is written: ${x.why.replaceAll("_", " ")}.`), "",
      ...(ask ? [ask, `Yes: ${nextLine(send!)}`] : sending ? ["To send it, name your workspace: the same command with --workspace-id and --workspace, from rightnow whoami --json."] :
        ["The file stays here. The catalog decides which settings the order takes.", ...gaps, ...proposals.map(p => p.says), preview])].join("\n") };
}
/** What a note of the traffic holds, and nothing else of what was read. */
const pick = ({ open_usual, prompt, answer, longest, days, requests, up_s }: Seen) => ({ open_usual, prompt, answer, longest, days, requests: requests ?? null, up_s: up_s ?? null });
const OURS = (lengths: boolean): string => lengths ? "That was read before this tool measured the server, because its own requests are in the counts until the server starts again."
  : "This tool has measured the server since it started, so its own requests are in the counts. They say nothing sure about how long yours are.";
const REPEATS = (began: boolean): string => began ? "The server's counts hold the repeats of rightnow bench --request until it starts again, so no sizes or times were taken from them."
  : "The server does not say when it started, and its counts can hold the repeats of rightnow bench --request, so no sizes or times were taken from them.";
const there = (file: string): boolean => { try { statSync(file); return true; } catch { return false; } };
/** The brief that stands in a file, "other" for anything else that is there, and null where nothing is. */
function standing(file: string): { brief: Brief; sha256: string; local?: LocalBrief } | "other" | null {
  if (!there(file)) return null;
  try {
    const s = statSync(file);
    if (!s.isFile() || s.size > LOCAL_BYTES) return "other";
    const raw = readFileSync(file), read = readBrief(raw);
    if (read.ok) return read;
    const local = localBrief(raw);
    return { brief: local.brief, sha256: briefSha(raw), local };
  } catch { return "other"; }
}

const NOT_TAKEN: Readonly<Record<string, readonly [string, string]>> = {
  privacy_not_yet: ["RightNow's new privacy policy does not apply to this account yet, so it cannot take these numbers.", "Read it at https://www.rightnowai.co/privacy. The owner can accept it on the website. A run starts without these numbers too."],
  brief_changed: ["The file changed on its way, so it was not taken.", "Write it again with rightnow brief and show it to the person again."],
  brief_limit: ["This workspace already has 20 such files waiting for a run.", "Use one of them, or wait a day. A run starts without these numbers too."],
};

/** RightNow's answers here are short. A longer one is no answer of RightNow's, and is not read to its end. */
const SHORT = { idleMs: 15_000, maxBytes: 64_000 }, CATALOG = { ...SHORT, maxBytes: 4_000_000 };

async function send(p: Parsed, io: Io, d: BriefDeps, sending: boolean): Promise<Result> {
  if (!sending) throw refused("not_open", `${NOT_YET}.`, "They stay on this machine, in your file. A run starts without them. Nothing was read or sent.");
  only(p, ["send", "sha256", "model", "gpu", "count", "workspace", "workspace-id"]);
  const setup = setupOf(p);
  const file = resolve(d.cwd ?? process.cwd(), pathArg(str(p, "send")!)), want = str(p, "sha256"), id = expectedWorkspace(p), pin = pinOf(p);
  if (want === undefined || !/^[0-9a-f]{64}$/.test(want)) throw usage("--send needs --sha256 with the digest of the file that the person read.", "It stands in data.sha256 of rightnow brief. Nothing was sent.");
  if (id === undefined) throw usage("--send needs --workspace-id with the workspace that the person read in the question.", "Write the file again with --workspace-id and --workspace, and ask its question. Nothing was sent.");
  let raw: Buffer;
  try {
    const s = statSync(file);
    if (!s.isFile() || s.size > FORM.bytes) throw usage("That is no file that the form can be.", "Nothing was sent.");
    raw = readFileSync(file);
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw usage("The file of --send could not be read.", "Write it again with rightnow brief. Nothing was sent.");
  }
  // The yes was given to one file. Another one is another question.
  if (briefSha(raw) !== want) throw refused("changed_here", "The file is not the one that the person read.", "Show it again and ask again. Nothing was sent.");
  const read = readBrief(raw), text = raw.toString("utf8");
  if (!read.ok) throw refused("not_as_written", sayOf(read.problems[0]!), "Nothing was sent.", { problems: read.problems.map(q => ({ ...q, says: sayOf(q) })) });
  // The request carries the very bytes that were shown.
  const body = JSON.parse(text) as unknown;
  if (JSON.stringify(body) !== text) throw refused("not_as_written", "The file is not as rightnow brief writes it.", "Write it again. Nothing was sent.");
  const session = await (d.session ?? current)();
  const catalog = await authed<{ brief?: unknown }>(session, { method: "GET", path: "/catalog", signal: io.signal, large: CATALOG });
  if (catalog.body?.brief !== 1) throw refused("not_open", `${NOT_YET}.`, "Keep the file. A run starts without it. Nothing was sent.");
  // And it was given for one workspace. This sign-in has to be in it, now and in the moment in which the file leaves.
  const me = await authed<{ workspace?: { id?: unknown; slug?: unknown } }>(session, { method: "GET", path: "/me", signal: io.signal, large: SHORT });
  const is = checkedWorkspaceId(me.body?.workspace?.id), slug = me.body?.workspace?.slug, to: Workspace = { id, slug: typeof slug === "string" && SLUG.test(slug) ? slug : null };
  const elsewhere = () => new CliError("other_workspace", "This sign-in is for another workspace than the one in the question.", "auth", "Nothing was sent. Leave the sign-in as it is, and ask the person which workspace they mean.");
  if (is === undefined || (pin !== null && to.slug === null)) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth", "Nothing was sent. Check it with rightnow whoami --json.");
  if (is !== id || (pin !== null && to.slug !== pin)) throw elsewhere();
  const r = await authed<{ ref?: unknown; sha256?: unknown; waits_until_utc?: unknown; error?: { code?: unknown } }>(session, { method: "POST", path: `/briefs/${want}`, body, pass: [403, 409, 422], large: SHORT },
    () => { if (!session.fixed && session.creds.workspace.id !== id) throw elsewhere(); });
  if (r.status !== 201) {
    const word = typeof r.body?.error?.code === "string" ? r.body.error.code : "", known = Object.hasOwn(NOT_TAKEN, word) ? NOT_TAKEN[word]! : null;
    if (r.status === 403 && !known) throw refused("not_allowed", "This sign-in may not send these numbers.", "The owner of the workspace can. Nothing was kept.");
    throw refused(known ? word : "refused_there", known?.[0] ?? "RightNow did not take the file.", known?.[1] ?? "Update the CLI, then write the file again. Nothing was kept.");
  }
  const { ref, sha256, waits_until_utc } = r.body ?? {}, until = utcTime(waits_until_utc);
  if (typeof ref !== "string" || !/^[0-9a-f]{32}$/.test(ref) || sha256 !== want || until === null) throw new CliError("server", "RightNow's answer about the file could not be read.", "network", "It may have arrived. Do not send it again before you asked the person.");
  // The check of the same workspace takes the reference and the digest together, and hands both to the Start page.
  const sent = sentText(ref, want), check = setup.model && setup.gpu ? nextStep(["check"], { name: "model", value: setup.model }, { gpu: setup.gpu, count: setup.count, brief: sent, workspace: to.slug ?? undefined, "workspace-id": id, "dry-run": true }) : null;
  return { command: "brief", ...(check && { next: [check] }), data: { state: "sent", sent: true, sha256: want, workspace: to, ref, brief: sent, waits_until_utc: until,
    next_step: `Tell the person that it was sent, and to which workspace. ${check ? "Then run next: it shows the check, with these numbers in --brief." : "Then add --brief with data.brief to rightnow check of this model, in the same workspace."} The numbers wait for one Start until data.waits_until_utc. Keep data.brief private.` },
    text: [`${marks().done} Sent to the workspace ${nameOf(to)}. It waits for a Start until ${whenHere(until)}.`, check ? `Next: ${nextLine(check)}` : `Add this to rightnow check: --brief ${sent}`].join("\n") };
}

/** `rightnow brief`, with what reads and measures a server handed in, so a test needs none. */
export const briefCommand = (d: BriefDeps, sending = d.sending ?? SENDING_OPEN): Command => ({
  words: ["brief"],
  summary: "Save server counts locally. Include engine, concurrency, request lengths and optional --bench speed. Ask the person first (--dry-run gives the question) and show them the whole form. No prompt, answer, address or name is in it. " +
    (sending ? "Send exactly that file only after a second yes (--send)." : "Preview measured settings for check or optimize with --from-brief. Nothing is sent: the file stays here."),
  params: [
    { name: "model", type: "string", description: "ORG/NAME for --from-brief when the server names no repository. Only its digest is saved." },
    { name: "gpu", type: "string", description: "GPU type for the preview line. Reads no GPU." },
    { name: "count", type: "number", numeric: { integer: true, minimum: 1, maximum: MAX_GPUS }, description: "GPU count for the preview line." },
    { name: "url", type: "string", description: "Read only the server's own counts at this URL, such as http://127.0.0.1:8000." },
    { name: "say", type: "string", description: "Use stated facts in the form's fields, such as traffic.open_peak=24. See data.open for gaps. Never guess." },
    { name: "bench", type: "boolean", description: "Measure speed too. This loads the server. Requires approval and --most-open." },
    { name: "most-open", type: "number", numeric: { integer: true, minimum: 1, maximum: 1024 }, description: "With --bench: the most requests at once that the person allowed." },
    { name: "minutes", type: "number", numeric: { integer: true, minimum: 1, maximum: MINUTES }, description: `With --bench: the most minutes, 1 to ${MINUTES} (default ${MINUTES}).` },
    { name: "out", type: "string", description: `Add to the file without removing entries. Default ${FILE} here.` },
    { name: "dry-run", type: "boolean", description: "Give the question for the person in data.ask. Reads and sends nothing." },
    API_KEY_ENV_PARAM,
    { name: "send", type: "string", description: sending ? "Send this file, exactly as the person read it. Only after their yes to data.ask." : `${NOT_YET}. Sends nothing.` },
    { name: "sha256", type: "string", description: "With --send: the digest of the file that the person read (data.sha256)." },
    ...(sending ? [
      { name: "workspace", type: "string" as const, description: "Use data.workspace.slug from rightnow whoami --json. The question names it. Send only there." },
      { name: "workspace-id", type: "string" as const, description: "Use data.workspace.id from rightnow whoami --json. Required to ask and send." },
    ] : []),
  ],
  booleans: ["bench", "dry-run"],
  readOnly: false,
  sendsOut: true,
  async run(p, io) {
    if (p.flags.has("send") || p.flags.has("sha256")) return send(p, io, d, sending);
    only(p, ["url", "model", "gpu", "count", "say", "bench", "most-open", "minutes", "api-key-env", "out", "dry-run", ...(sending ? ["workspace", "workspace-id"] : [])]);
    str(p, "api-key-env"); // A missing value is said here, before the question.
    return write(p, io, d, sending);
  },
});
