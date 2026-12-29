import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiBase, byDeadline, onlyRoutes } from "./api/client.ts";
import { authorizeWords, bodySha, sureFit } from "./ask-first.ts";
import { LAST_SECONDS_MS } from "./auth/login.ts";
import { store, type Pending } from "./auth/store.ts";
import { chosenCopy, COPY_QUESTION, copyFlags, copyIsGone, copyOffered, type ConvertedCopy } from "./converted-copy.ts";
import { copyTaken } from "./copy-taken.ts";
import { PERSONAL } from "./because.ts";
import { CHECKED_STEP, checkedOf } from "./checked.ts";
import type { Command } from "./commands.ts";
import { hostLabel } from "./core/agent.ts";
import { bool, only, str, type Parsed } from "./core/args.ts";
import { askedWhen, askingOf, CODE, codeOf, stillOpen, usedUp } from "./core/asking.ts";
import { realClock } from "./core/clock.ts";
import { ERRORS } from "./core/codes.ts";
import { CliError, SIGNED_OUT, usage } from "./core/errors.ts";
import { lastStartWords, saysLastStart, withoutLastStart, type LastSaid } from "./core/last-start.ts";
import { ONCE_PRESSED, signInSay, startPageSay, unseenSay } from "./core/human.ts";
import { usd } from "./core/money.ts";
import { carriesYes, event, fitsAnswer, nextLine, nextStep, waitFor, type Io, type Next, type PlainPage, type Result } from "./core/output.ts";
import { checkedWorkspaceId, pinOf, SLUG } from "./core/read-workspace.ts";
import { typedKind } from "./gpu-spelling.ts";
import { unreadAdvice, type Report } from "./machine/doctor.ts";
import { isModelId, modelOfLink } from "./machine/hf.ts";
import { hubNameLine, sameModel, singleName } from "./model-check.ts";
import { modelsCommand } from "./models/road.ts";
import { candidateWords, fitWords, GPU_KIND, type CandidateAnswer } from "./one-job.ts";
import { hereLine } from "./own/able.ts";
import { foldersOpen, ownCommand } from "./own/road.ts";
import { asPerson, type inProcess } from "./person-order.ts";
import { CARD_DIFFERENCE, checkLine, ESTIMATE_TEXT, holdsBoard, JSON_BROWSER_WAIT_S, LATE, localSignIn, nameHereOnDisk, ORDERED_FOR, pinHolds, within, type CheckData } from "./remote.ts";
import { newStartAttempt, validStartAttempt } from "./start-return.ts";

// Opt in by name. No future option on check, connect or optimize becomes an input here.
const SETTINGS = ["gpu", "count", "revision", "converted-copy-of", "target-ms", "at-load", "usual-load", "answers", "focus", "sizes",
  "preference", "half-precision", "shared-card", "personal", "own", "between", "workspace"];
/**
 * Everything that preparing may ask RightNow for, in every option and every state: who is signed in and the sign-in itself, the
 * list, the check, the Start page and what became of it. An order, a lent computer, a payment and a file are not on it, so
 * api/client.ts sends none of them from here, whatever a step says.
 */
export const PREPARE_ROUTES = /^(?:GET \/(?:me|catalog|look|starts\/[0-9a-f]{32}|optimizations(?:\?[^#]*|\/[0-9a-f-]+(?:\/(?:detail|events)(?:\?[^#]*)?)?)?)|POST \/(?:look|check|starts|par|token(?:\/refresh|\/revoke)?|device\/(?:code|token)))$/;
/** With --watch it only reads: the page's status and that one run, never the workspace's list of runs, beside the public list of GPU types and keeping the sign-in that is there. */
export const WATCH_ROUTES = /^(?:GET \/(?:me|catalog|starts\/[0-9a-f]{32}|optimizations\/[0-9a-f-]+(?:\/(?:detail|events)(?:\?[^#]*)?)?)|POST \/token\/refresh)$/;
export function prepareCommand(check: Command, run: ReturnType<typeof inProcess>): Command {
  return {
    words: ["prepare"], readOnly: false, sendsOut: true,
    summary: "Prepare Start without ordering or paying. Run the same line again until data.state is ready. With --watch it waits for Start and follows the run.",
    params: [
      ...check.params.filter(p => p.name === "model" || SETTINGS.includes(p.name)).map(p => ({ ...p, required: false,
        ...(p.name === "gpu" && { description: "One GPU type, or here to check this computer and use its GPUs." }),
        ...(p.name === "count" && { description: "GPU count. Defaults to one for a named type and the local count for here." }),
      })),
      { name: "agreed", type: "string", generated: true, description: "Only from data.if_yes, after a yes to the whole question. Valid here for one preparation within 24 hours." },
      { name: "watch", type: "boolean", description: "With the same model and settings: read that Start page, then its run. It only reads. Repeat the same call while it waits." },
    ],
    booleans: ["personal", "own", "watch"],
    run: (p, io) => agentOrder(p, io, run),
  };
}

const PYTHON = "If this computer needs RightNow's Python, the download is 0.23 to 3.5 GB and can take several minutes.";
type Run = ReturnType<typeof inProcess>;
type Workspace = { id: string; slug: string };
type Preview = {
  body: { hf_repo: string; hf_revision?: string; runs_on?: string };
  body_sha256: string;
  ask: string;
  link_says?: string;
  for_start_page?: { answers?: string; usual_load?: number; between?: string };
};
type Check = Partial<CheckData> & { requested_revision?: string; candidates?: CandidateAnswer[]; gpu_says?: string; this_computer?: { says: string }; review_required?: boolean; start_unconfirmed?: boolean };
const forPerson = (c?: Check) => typeof c?.says?.fact === "string" ? { says: c.says, ...(c.also && { also: c.also }), ...(c.also_left_out && { also_left_out: c.also_left_out }) } : {};

/**
 * How the sign-in comes, before the yes. Which of the two it is stands in the answer after the yes: an agent asks from inside
 * its sandbox and goes on outside of it, and a question that differed there would be asked twice.
 */
const SIGN_IN_WAYS = "A page opens here, or you get an address to open.";

function question(d: Preview, w: Workspace | null, ended: boolean, pin: string | null): string {
  const page = d.for_start_page;
  const settings = [page?.answers && `answers ${page.answers}`, page?.usual_load && `usual load ${page.usual_load}`, page?.between].filter(Boolean);
  return [
    `May I check fit and cost with RightNow and prepare the Start page${w || pin ? ` in your workspace ${w?.slug ?? pin}` : " in the workspace you authorize"}?`,
    [d.link_says, d.ask].filter(Boolean).join(" "),
    `The page can receive these settings and the check result${settings.length ? `, with ${settings.join(", ")}` : ""}.`,
    ...(!w ? [`${ended ? "Your sign-in ended. " : ""}${SIGN_IN_WAYS} ${authorizeWords(hostLabel())}`] : []),
    ...(d.body.runs_on === "theirs" ? [PYTHON] : []),
    "It starts nothing and costs nothing.",
  ].join(" ");
}

/** What a check's stop names in its step: who pays and what is missing, the page with this very setup, and the setups that can start. Each is told as the check told it. */
const NAMED = ["reopens_utc", "start_open", "missing_cents", "pay_cents", "pass_by", "start_url", "payer_link"];
/** The steps of a stop. One that only reads stands in next. One that carries a yes, signs in, lends or leads to Start waits for the person's word. */
function onwards(r?: Result): Pick<Result, "next" | "ifYes"> {
  const steps = r?.next ?? [], waits = (n: Next) => carriesYes(n) || ["connect", "optimize", "login"].includes(n.argv[1]!);
  const next = steps.filter(n => !waits(n)), ifYes = r?.ifYes ?? steps.find(waits);
  return { ...(next.length && { next }), ...(ifYes && { ifYes }) };
}

function stopped(reason: string, say: string, r?: Result): Result {
  const c = r?.data as Check | undefined, checked = checkedOf(c);
  const told = Object.entries(c ?? {}).filter(([k, v]) => v != null && k !== "checked" && !(k === "start_open" && v === true) && (NAMED.includes(k) || new RegExp(`\\bdata\\.${k}\\b`).test(say)));
  // The whole answer has to fit what a coding agent's host shows, and the sentence stands in it twice.
  const named = Buffer.byteLength(JSON.stringify([say, say, checked, told])) < 7_000 ? told : told.filter(([k]) => NAMED.includes(k));
  // The list has a member and a step of its own. The one line for the person is the reason alone.
  say = say.replace(CHECKED_STEP, "").replace(/\s+/g, " ").trim();
  const next_step = checked ? `${CHECKED_STEP} ${say}` : reason === "no_gpu" ? "Tell the person data.say." : say;
  if (c?.says?.fact) {
    const { fact, next } = c.says;
    say = [c.reopens_utc ? `${fact} ${next}` : `${next} ${fact}`, ...(c.also ?? []).map(pair => `${pair.next} ${pair.fact}`)].join(" ");
  }
  return { command: "prepare", exit: r?.exit ?? "refused", text: say,
    data: { state: "stopped", reason, say, next_step, ...Object.fromEntries(named), ...forPerson(c), ...(checked && { checked }), ...(c?.open_order_id && { open_order_id: c.open_order_id }),
      ...(c?.review_required && { review_required: true }), ...(c?.start_unconfirmed && { start_unconfirmed: true }) },
    ...(r?.human && r.human.action !== "start_run" && { human: r.human }), ...onwards(r) };
}

const AFTER_LEND = "Show the person data.card and data.say, where they are given, then data.question whole, word for word, and end your turn. Never answer for them. Only with their yes run data.if_yes. " +
  "Then run data.resume, not the next of that answer.";
/** What is missing on this computer and does not stop the preparation is told once, in a member of its own. The question keeps its words, and the code of its yes. */
const WARN_FIRST = "Show the person data.warns, then data.say whole, word for word, and end your turn. Only with their yes to data.say run data.if_yes.";
const NEEDS_COMPILER = "This computer can't run it until a C compiler is installed.";
/** The program that lends this computer still gets ready, so the same line looks again. Or it ended with an answer of its own: a question of it is shown like the one before the lend. */
function lendComes(r: Result, line: Next): Result {
  const { state, says = "", card, question, until_utc, reason, next_step } = r.data as { state?: string; says?: string; card?: string; question?: string; until_utc?: string; reason?: string; next_step?: string };
  const say = says.replace(/\r?\n+/g, " ");
  if (state === "getting_ready") return { command: "prepare", data: { state, say }, next: [line] };
  if (question && r.ifYes) return { command: "prepare", data: { state: card ? "lend" : "ask", ...(card && { card }), question, say, until_utc, resume: line, next_step: AFTER_LEND }, ifYes: r.ifYes };
  return stopped(reason ?? state ?? "unknown", [say, next_step].filter(Boolean).join(" ") || r.text || "This computer is not offered. Run the same line again.", r);
}

/** The program that lends names its own command as the way on. Nobody ran that one here, and it knows neither the model nor the page. */
const backToPrepare = (line: Next) => (e: unknown): Result => {
  // A release without that road holds no line of it, so its command is not spelled out here.
  const own = /run rightnow c\w+ again/g;
  if (!(e instanceof CliError) || !e.hint || e.hint.search(own) < 0) throw e;
  const r = stopped(String(e.data?.reason ?? e.code), `${e.message} ${e.hint.replaceAll(own, "run the same line again")}`, { command: "prepare", data: e.data ?? {}, exit: e.exit });
  return { ...r, data: { ...r.data as object, resume: line }, next: [line] };
};

/** The recording of a real call comes before Start. That is a step and no end: the recorder's own answer leads to the check with it, and that check to the Start page. */
const RECORD_ON = "The check with the recording leads on to the Start page, so follow its answers and do not run this line again.";
async function recording(r: Result, first: string | undefined, p: Parsed, workspace: string): Promise<Result | undefined> {
  const line = first && r.next?.find(n => n.argv[1] === "models");
  if (!line) return;
  const models = modelsCommand();
  if (!models) return;
  // What was named for rented GPUs is none of this computer's, with a recording that is here and with one that comes.
  const record = await models.recordFor(theirs(p) ? line : models.carrying(line, { gpu: "here", own: true })), found = "modified" in record, waits = "waits" in record;
  const next = found || waits ? checkLine({ ...p, words: ["check", record.model] },
    // A number typed for GPUs of RightNow is none of this computer's.
    settings(p).filter(([key]) => !["revision", "gpu", "personal", "own", "workspace", ...(theirs(p) ? [] : ["count"])].includes(key)),
    { revision: record.revision, gpu: "here", [bool(p, "personal") ? "personal" : "own"]: true, call: waits ? record.waits : record.file, "workspace-id": workspace, "dry-run": true }) : record.next;
  // Anybody can write such a file, a cloned project too. Only the note of this computer says that it was made here.
  const asks = found && !record.noted;
  const typed = modelOfLink(p.words[1]!)?.model ?? p.words[1], named = (r.data as Check).model;
  const recorded = found ? `A recording for this model and commit is here: ${record.file}. The file was last changed at ${record.modified}.${asks ? " This computer has no note that it was made here. Is it yours?" : ""}` : waits ? "Run your program once to its end. Then I go on with its recording." : first;
  const say = [typed !== named && sameModel(typed, named) && hubNameLine(named), recorded].filter(Boolean).join(" ");
  const step = waits ? models.RUN_FIRST : !found ? models.MISSING_STEP : `${asks ? "Ask the person data.say and end your turn. If it is theirs, run data.if_yes to preview the recording. If it is not, they move the file away and you run this line again." : "Run next to preview the recording."} Show it whole and wait for their yes before sending it.`;
  const places = (r.data as { places?: CandidateAnswer["places"] }).places;
  const answer = (show: boolean): Result => ({ command: "prepare", text: say, ...(asks ? { ifYes: next } : { next: [next] }),
    // Where a recording is here already, "let it record one" is not what comes next.
    data: { state: "record", say, ...(!found && !waits && forPerson(r.data as Check)), ...(show && { places }), next_step: [show && "Show the rows in data.places as given.", step, RECORD_ON, "waits" in record && `If that recorder was made for another model, run this in place of the command in next: ${nextLine(record.fresh)}`].filter(Boolean).join(" ") } });
  const full = answer(!!places?.length);
  return fitsAnswer(full) ? full : answer(false);
}

function no(r: Result): Result {
  const c = (r.data ?? {}) as Check;
  const reason = c.start_stop ?? c.why_exact ?? c.why ?? c.not_yet ?? c.not_startable ??
    (c.start_unconfirmed ? "start_unconfirmed" : c.open_order_id ? "open_run" : c.review_required ? "review_required" : "unknown");
  return stopped(reason, c.next_step ?? "Review this check in the original workspace. Do not submit again.", r);
}

type Progress = {
  scope: string; workspace?: string; approval: string; body: string;
  looked?: boolean; authorizing?: string; amount?: number; ended?: boolean;
  /** What the first look found missing here. It stands beside each first question. */
  warns?: string;
  /** Until when the sign-in in `authorizing` can be answered. */
  authorizing_until?: number;
  checked?: Check; terms?: string; last?: LastSaid; start?: Next["arguments"]; gpus?: string;
  attempt?: { hash: string; value: string };
  wait?: Next["arguments"]; ready?: Result; code?: string; until?: number;
  run?: Next["arguments"]; over?: true;
  /** For a GPU that is on no list of RightNow's: the code of the question that describes it, the yes to that one, and its Start page. */
  asked?: string; described?: string; plain?: PlainPage;
};
/** The sign-in that was begun for this workspace and still waits for its press. */
function heldSignIn(pin: string | null) {
  const pending = store.readPending();
  return pending && pending.api === apiBase() && !("outcome" in pending && pending.outcome) &&
    (pending.workspace ?? null) === pin && answerableUntil(pending) > Date.now() ? pending : null;
}
/** What the sign-in is about to bring, as its own step says it: a code or a link that already waits, or what this computer can open. */
const signInStep = (held: ReturnType<typeof heldSignIn>): Next => nextStep(["login"], null, held ? ("device_code" in held ? { device: true } : { "no-browser": true }) : {});
type Book = ReturnType<typeof journal>;
type Lines = { again: (code?: string) => Next; watch: Next; /** On their own GPUs, for whom these settings order the run. */ whose?: "personal" | "own" };

// Keep the approval and its original lifetime through interruption. Never persist a login link or a device code.
function journal(dir: string, scope: string, signal: AbortSignal) {
  const file = join(dir, scope), number = askingOf(file + ".ask");
  const seal = (data: Progress) => codeOf(number, JSON.stringify(data));
  function read(): Progress | undefined {
    let saved: { data: Progress; proof: string };
    try { saved = JSON.parse(readFileSync(file, "utf8")); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw usage("This preparation could not be read. Check the original workspace and run before starting another.");
    }
    if (saved.data?.scope === scope && saved.proof === seal(saved.data)) return saved.data;
    return;
  }
  function save(data: Progress) {
    signal.throwIfAborted();
    if (!stillOpen(file + ".ask", number)) throw usage("This preparation expired. Check the original workspace and run.");
    const temp = file + "." + randomUUID();
    writeFileSync(temp, JSON.stringify({ data, proof: seal(data) }), { mode: 0o600, flag: "wx", flush: true });
    renameSync(temp, file);
  }
  return { read, save, number, since: () => askedWhen(file + ".ask"), forget() { signal.throwIfAborted(); usedUp(file); usedUp(file + ".ask"); } };
}

// A saved step is data. Rebuild only one checked invitation or its bound status read, never dispatch stored argv.
function pageLine(args: Next["arguments"], workspace: string, watch: boolean): Next {
  const { model, ...flags } = args;
  const allowed = [...SETTINGS, "workspace-id", "check-sha256", "start-sha256",
    ...(watch ? ["wait", "until", "start-attempt", "payment-shown"] : ["start-only", "prepared"])];
  if (typeof model !== "string" || !isModelId(model) || flags["workspace-id"] !== workspace ||
      !flags["check-sha256"] || !flags["start-sha256"] ||
      (watch ? flags.wait !== true || typeof flags["start-attempt"] !== "string" || !validStartAttempt(flags["start-attempt"]) : flags["start-only"] !== true) ||
      Object.entries(flags).some(([key, v]) => !allowed.includes(key) || !(v === true || typeof v === "number" || typeof v === "string"))) {
    throw usage("The original Start step could not be verified. Do not submit again.");
  }
  return nextStep(["optimize"], { name: "model", value: model }, {
    ...flags as Record<string, string | number | true>, ...(watch && { until: "done" }),
  });
}

/** After this long the run's own line takes over from the watch: the record of a preparation ends with its yes, after a day. */
const HAND_OVER_MS = 22 * 3_600_000;
async function watchPage(book: Book, io: Io, run: Run, lines: Lines): Promise<Result> {
  const progress = book.read();
  if (progress?.plain && progress.ready && progress.workspace && !progress.run) {
    const seen = await watchHere(progress, io);
    if (typeof seen === "string") return { command: "prepare", data: { state: "waiting", start_state: "pending", say: seen }, next: [seen === LEND_GONE ? lines.again() : lines.watch] };
    progress.run = seen;
  }
  if (!progress || !(progress.wait || progress.run) || !progress.workspace) return stopped("no_page", "No Start page of this model and these settings stands here. Prepare it first with the same line without --watch, or check your runs.");
  const line = progress.run ? runLine(progress.run, progress.workspace) : pageLine(progress.wait!, progress.workspace, true);
  if (lines.whose && typeof progress.run?.id === "string") ORDERED_FOR.set(progress.run.id, lines.whose);
  const result = await run(line.argv.slice(1, -1), io);
  const data = result.data as { start_state?: string; started?: boolean; id?: string; settled?: boolean; waiting_for?: string; last_press?: string };
  const follow = result.next?.find(n => n.argv[1] === "run" && n.arguments.wait && n.arguments.until === "done");
  // An update ends the wait. A later check must not redisplay this page from the saved preparation.
  if (data.start_state === "ended") {
    book.forget();
    return { ...result, command: "prepare" };
  }
  const pending = data.start_state === "pending";
  if (pending && result.next?.some(n => n.arguments["payment-shown"] === true)) progress.wait!["payment-shown"] = true;
  if (follow && data.id && follow.arguments.id === data.id && follow.arguments["workspace-id"] === progress.workspace) {
    progress.run = follow.arguments;
  }
  if (data.started || progress.run || data.settled) delete progress.ready;
  if (data.settled) progress.over = true;
  book.save(progress);
  const waiting = pending || (follow && progress.run === follow.arguments), long = Date.now() - (book.since() ?? 0) > HAND_OVER_MS;
  return { ...result, command: "prepare",
    // The wait goes on and nothing failed. A coding agent shows any other exit of a background task as a failure.
    ...(waiting && result.exit === "network" && { exit: undefined, exitMeans: undefined }),
    ...(pending && !data.waiting_for && !data.last_press && { data: { ...data, next_step: "Start is still pending. Use next to keep watching. No reply is needed." } }),
    ...(waiting && !result.human && { next: [long && follow ? follow : lines.watch] }) };
}

const LEND_GONE = "This computer is not lent any more, and no run of it is known here. If you pressed Start, say so, and I look at your runs first.";
/** How often a wait looks at this computer's own files for the run that began on it. */
const HERE_MS = 2_000;
/** Another page can start a run on this computer too. A commit speaks only where the person named one. */
function ofAnotherPage(run: { repo: string; revision: string } | undefined, c: Check | undefined): boolean {
  return !!run && !!c?.model && (run.repo.toLowerCase() !== c.model.toLowerCase() || (/^[0-9a-f]{40}$/.test(c.requested_revision ?? "") && run.revision !== c.requested_revision));
}
/** A page that holds no name of the GPU gives no press back, so the computer that was lent for it says when its run begins. Nothing is asked online. */
async function watchHere(progress: Progress, io: Io): Promise<Next["arguments"] | string> {
  const own = ownCommand(), end = Date.now() + (io.waitCapS ?? JSON_BROWSER_WAIT_S) * 1000;
  for (;;) {
    const lent = own?.lentHere(process.env);
    const other = lent?.what === "run" && ofAnotherPage(lent.model, progress.checked);
    if (lent?.what === "run" && lent.run && !other) return { id: lent.run, "workspace-id": progress.workspace!, wait: true, until: "done" };
    if (!lent) return LEND_GONE;
    if (io.signal?.aborted || Date.now() + HERE_MS >= end) return other ? `This computer is busy with a run from another page, of ${isModelId(lent.model!.repo) ? lent.model!.repo : "another model"}. The page you prepared still waits for its Start. Use next to keep watching.` : "Start is still pending. Use next to keep watching. No reply is needed.";
    await realClock.sleep(HERE_MS, io.signal);
  }
}

function runLine(args: Next["arguments"], workspace: string): Next {
  const { id, ...flags } = args;
  const allowed = ["workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings",
    "wait", "until", "timeout", "question-shown", "told", "heard", "news-cursor", "news-exit"];
  if (typeof id !== "string" || flags["workspace-id"] !== workspace || flags.wait !== true || flags.until !== "done" ||
      Object.entries(flags).some(([k, v]) => !allowed.includes(k) || !(v === true || typeof v === "number" || typeof v === "string"))) {
    throw usage("The original run wait could not be verified. Check the run in the original workspace.");
  }
  return nextStep(["run"], { name: "id", value: id }, flags as Record<string, string | number | true>);
}

function ready(w: Workspace, d: Preview, c: Check, page: Result, next: Next, code?: string, card?: string): Result {
  const human = page.human, most = (page.data as Check).at_most_cents ?? c.at_most_cents;
  if (human?.action !== "start_run" || !human.link || most === undefined) return no(page);
  const one = c.candidates?.[0], gpu = one?.gpu_kind ?? c.gpu, count = one?.gpu_count ?? c.count;
  // Said once, right before the link.
  const last = (page.data as Check).last_start ?? c.last_start, before = c.before_start && withoutLastStart(c.before_start);
  const device = card ?? (gpu && count ? candidateWords([{ gpu_kind: gpu, gpu_count: count }]) : "the selected GPUs");
  const checked = checkedOf(c), name = sameModel(d.body.hf_repo, c.model) ? c.model : d.body.hf_repo;
  const returned = (page.data as Check).model, model = sameModel(name, returned) ? returned : name;
  const say = [
    model !== d.body.hf_repo && !human.say.includes(hubNameLine(model)) && hubNameLine(model),
    `Workspace ${w.slug}. ${model} on ${device}.`, c.gpu_says,
    code && !human.say.includes(code) && `Match this computer's code ${code} on Start.`,
    `Fit: ${one ? fitWords(one) : "unknown"}. At most ${usd(most)}. ${ESTIMATE_TEXT}`,
    c.before_yes && (!one || !sureFit(one)) && before,
    c.before_yes ?? [before, ...(c.about_run ?? [])].filter(Boolean).join(" "),
    !saysLastStart(human.say) && lastStartWords(last).says,
    human.say,
  ].filter(Boolean).join(" ").replace(/\r?\n+/g, " ");
  return { command: "prepare", data: { state: "ready", workspace: w, ...(c.converted_copy && { converted_copy: c.converted_copy }), at_most_cents: most, ...(last && { last_start: last }),
    ...(checked && { checked, next_step: CHECKED_STEP }), ...(code && { code }), link: human.link, say }, human: { ...human, ...waitFor(next), say }, next: [next] };
}

const sameWorkspace = () => new CliError("other_workspace", "The workspace changed. No model details were sent.", "auth", ERRORS.other_workspace.next);
/** Until when a page or a code can be answered: the sign-in itself makes a new code in the last seconds of one (pendingHere). */
const answerableUntil = (p: Pending): number => Date.parse(p.expires_utc) - ("device_code" in p ? LAST_SECONDS_MS : 0);
const changedLogin = () => new CliError("workspace_unverified", "The authorization changed. Check the original workspace.", "auth", ERRORS.workspace_unverified.next);

/** What only the person knows, each with its own plain question. A step can't be written without it, so none is given. */
function needs(p: Parsed): Result | undefined {
  const given = p.words[1];
  const list = [
    ...(given === undefined ? [{ name: "model", question: "Which model should become faster? Its name on Hugging Face or the link of its page is enough." }]
      : singleName(modelOfLink(given, true)?.model ?? given) ? [{ name: "model", question: "Which model is it on Hugging Face? I need its whole name, with its owner, or the link of its page." }] : []),
    ...(str(p, "gpu") === undefined ? [{ name: "gpu", question: "Should it run on the GPU of this computer, or on another type?" }] : []),
  ];
  if (!list.length) return;
  return { command: "prepare", data: { state: "ask", say: list.map(n => n.question).join(" "), needs: list,
    next_step: "Ask this and wait. Then run the same line with the answer in it: the model first, --gpu here for this computer, or --gpu with a name from rightnow catalog and --count. A recorded call of theirs goes with rightnow check." } };
}

/** A list of files has a yes of its own, and only the check asks for it. The path given here is not repeated. */
const folderChecked = (parent = ""): CliError => usage("prepare takes no model in a folder.",
  `Nothing was sent. On the computer that holds the folder, run this with its path for DIR: rightnow check DIR --made-from ${isModelId(parent) ? parent : "ORG/NAME"} --gpu here`);

/** Written as only a path is. */
const isPath = (given: string): boolean => /^(?:\.{1,2}$|(?:\.{0,2}|~)[\\/]|[a-z]:[\\/])/i.test(given);

async function agentOrder(p: Parsed, io: Io, run: Run): Promise<Result> {
  const given = p.words[1]?.trim() ?? "", linked = modelOfLink(given, true);
  const folder = isPath(given) || given && (!linked || given === `${linked.model}/`) && !p.flags.has("revision") && nameHereOnDisk(given) === "folder";
  if (foldersOpen() && (p.flags.has("made-from") || folder)) throw folderChecked(str(p, "made-from"));
  // An option that this release does not know is said before anything about the folder.
  if (folder && [...p.flags.keys()].every(name => [...SETTINGS, "agreed", "watch"].includes(name))) throw usage("A folder needs its model's name on Hugging Face.",
    "Nothing was sent. Replace ORG/NAME with the full name or the link to its page. Run rightnow prepare ORG/NAME --gpu here");
  only(p, [...SETTINGS, "agreed", "watch"]);
  // Names of GPU types are written small everywhere, and typed as on the card.
  const typed = str(p, "gpu");
  if (typed !== undefined) p = { ...p, flags: new Map(p.flags).set("gpu", typedKind(typed.trim().toLowerCase())) };
  if (p.words.length > 2 || p.rest.length) throw usage("prepare takes one model.");
  const watch = bool(p, "watch"), agreed = str(p, "agreed");
  const model = linked?.model ?? (isModelId(given) ? given : undefined);
  chosenCopy(str(p, "converted-copy-of"), str(p, "revision"));
  if (model) copyTaken(model, p.flags, () => withoutCopy(p, model));
  const asked = needs(p);
  if (asked) return asked;
  if (!model || !GPU_KIND.test(str(p, "gpu")!)) throw usage("prepare takes a model as ORG/NAME and one GPU type, or here for this computer.", "rightnow catalog lists the types. A recorded call goes with rightnow check.");
  if (watch && agreed !== undefined) throw usage("--watch only reads. It takes no --agreed.", "Take the line in next as it stands.");
  if (agreed !== undefined && !CODE.test(agreed)) throw usage("--agreed holds what the first call gave.", "Take data.if_yes as it stands.");
  if ([...p.flags.values()].some(v => typeof v === "string" && (!/^[a-zA-Z0-9_,.:@-]+$/.test(v) || v.includes("..")))) {
    throw usage("A setting holds a character that no setting of a check has.", "For a recorded call use rightnow check.");
  }
  const lines: Lines = { again: code => checkLine(p, settings(p), { agreed: code }, "prepare"), watch: checkLine(p, settings(p), { watch: true }, "prepare"),
    ...(theirs(p) && { whose: bool(p, "personal") ? "personal" : "own" }) };
  const ms = Math.min(io.waitCapS ?? 98, 98) * 1000, end = Date.now() + ms;
  const result = await within(signal => byDeadline(end, () => onlyRoutes(watch ? WATCH_ROUTES : PREPARE_ROUTES, () => prepareCall(p, io, run, model, watch, end, signal, lines)), signal), ms, io.signal);
  if (result !== LATE) return result;
  // What was done until here is written down, so the same line goes on from there. Nothing failed.
  return { command: "prepare", ...(io.signal?.aborted && { exit: "stopped" as const }),
    data: { state: "waiting", say: "Still at work. The same line goes on from here." }, next: [watch ? lines.watch : lines.again(agreed)] };
}

const settings = (p: Parsed) => [...p.flags].filter(([k]) => k !== "agreed" && k !== "json" && k !== "watch");
/** The same preparation of the model itself. */
const withoutCopy = (p: Parsed, model: string): Next => checkLine({ ...p, words: ["prepare", model] }, settings(p).filter(([name]) => name !== "revision" && name !== "converted-copy-of"), {}, "prepare");
/** What was typed as a line in a sentence, without the settings in `leave`. A model given by its link stands there by its name. */
function lineWords(p: Parsed, leave: readonly string[], here = false): string {
  const link = modelOfLink(p.words[1]!);
  const flags = new Map(settings(p).filter(([k]) => !leave.includes(k)));
  if (here) flags.set("gpu", "here");
  if (link?.revision) flags.set("revision", link.revision);
  const line = checkLine(link ? { ...p, words: ["prepare", link.model] } : p, flags, {}, "prepare");
  return ["rightnow", ...line.argv.slice(1).filter(w => w !== "--json")].join(" ");
}
/**
 * --personal beside a GPU type by its name mostly means the card in their own computer. Before anything is asked the line for that one
 * stands in `says`. "": nothing to clear up.
 */
function personalNamed(p: Parsed, says = (own: string): string => `For the GPU of this computer run ${own}.`): string {
  if (!bool(p, "personal") || str(p, "gpu") === "here") return "";
  return `${PERSONAL} ${says(lineWords(p, ["gpu"], true))}`;
}
/** This preparation is over or can't go on as it stands: it is forgotten, and the same line asks anew. */
const ANEW = Symbol("anew");

async function prepareCall(p: Parsed, io: Io, run: Run, model: string, watch: boolean, end: number, signal: AbortSignal, lines: Lines): Promise<Result> {
  const dir = store.preparationsDir();
  const inner: Io = { entry: io.entry, json: true, signal, tty: io.tty,
    out: io.out, err: () => {}, agentOrder: {},
    // The one thing a person has to see while a call still runs is where to press Authorize.
    onEvent: e => { if (e.event === "sign_in_waits") event(io, e); },
    get waitCapS() { return Math.max(1, Math.floor((end - Date.now()) / 1000) - 2); },
    get servesKits() { return io.servesKits; },
    get order() { return io.order; }, set order(value) { io.order = value; } };
  // One model with its settings on one service is one preparation. Where their own computer is meant, each computer has its own, also in a home folder that several share.
  const place = theirs(p) ? ownCommand()?.computer() : undefined;
  const scopeOf = (line: Parsed) => bodySha([apiBase(), place, line.words[1], settings(line).sort()]);
  const scope = scopeOf(p);
  let book = journal(dir, scope, signal);
  const kept = book.read();
  if (theirs(p) && !kept && !watch) io.err(LOOKS_HERE);
  // A run that is followed holds no other preparation up, so it is read before the lock.
  if (watch || ((kept?.wait || kept?.run) && !kept.ready && !kept.over)) return watchPage(book, Object.assign(inner, { onEvent: io.onEvent }), run, lines);
  // This separate lock never blocks the session's own refresh or the browser's settlement.
  const unlock = await store.lockSettle(process.env, { dir, strict: true, giveUp: () => signal.aborted });
  try {
    for (let turn = 0, gone = ""; ; turn++) {
      signal.throwIfAborted();
      book = journal(dir, scope, signal);
      const result = await prepare(p, inner, run, model, scope, book, lines, async (copy, workspace) => {
        // The new commits change both the preview and the preparation. Bind this answer to the new pair,
        // the same workspace and the settings just shown. Never forward the previous approval.
        const flags = new Map(settings(p));
        for (const [key, value] of Object.entries(copyFlags(copy))) flags.set(key, value);
        const line = { ...p, words: ["prepare", model], flags }, nextScope = scopeOf(line);
        const preview = await previewOf(line, inner, run);
        book.forget();
        const next = journal(dir, nextScope, signal);
        const agreed = codeOf(next.number, JSON.stringify([nextScope, previewDigest(preview), workspace?.id, COPY_QUESTION]));
        return { command: "prepare", data: { state: "ask", say: COPY_QUESTION, ask: COPY_QUESTION, converted_copy: copy },
          ifYes: checkLine(line, flags, { agreed }, "prepare") };
      });
      signal.throwIfAborted();
      if (result !== ANEW) {
        const data = result.data as { state?: string; say?: string };
        // The yes to the copy has ended, so the preparation begins again without it, with its own first question.
        if (copyIsGone(result)) return { ...result, next: [withoutCopy(p, model)] };
        return gone && result.ifYes && data.state === "ask" ? { ...result, data: { ...data, say: `${gone} ${data.say}` } } : result;
      }
      // A run that ended was told of. A page that ended was not, and somebody can have pressed Start in its last minute.
      gone = book.read()?.over ? "" : PAGE_GONE;
      book.forget();
      // Forgotten once, the same line can only ask. Twice in one call would be a fault of ours.
      if (turn > 0) return stopped("unknown", "This preparation could not go on. Run the same line again.");
    }
  } catch (e) {
    if (e instanceof CliError && (e.exit === "refused" || e.exit === "machine")) {
      return stopped(String(e.data?.reason ?? e.code), [e.message, e.hint].filter(Boolean).join(" "), { command: "prepare", data: { ...e.data, checked: checkedOf(e.data) }, exit: e.exit, human: e.human, next: e.next, ifYes: e.data?.if_yes as Next | undefined });
    }
    throw e;
  } finally { unlock(); }
}
/** The first call reads this computer before it asks anything. */
const LOOKS_HERE = "RightNow looks at this computer first. Nothing about it is sent.";
const theirs = (p: Parsed): boolean => str(p, "gpu") === "here" || bool(p, "own") || bool(p, "personal");
const plainPage = (memory: boolean) => `${memory ? CARD_DIFFERENCE.memory : CARD_DIFFERENCE.type}. The page learns of it from this computer, so name the model there yourself. Press Start only if At most there is no more than the total above.`;
const PAGE_GONE = "The Start page from before has ended, and no press of Start is known here. If you did press it, say so, and I look at your runs first.";
/** How long the page's own status is asked for before anything on it is made again. */
const GLANCE_S = 3;

const previewDigest = (d: Preview) => bodySha([d.body_sha256, d.for_start_page, d.ask, d.link_says]);
async function previewOf(p: Parsed, io: Io, run: Run): Promise<Preview> {
  io.signal?.throwIfAborted();
  const line = nextStep(["check"], { name: "model", value: p.words[1]! }, { ...Object.fromEntries(settings(asPerson(p))), "dry-run": true });
  return (await run(line.argv.slice(1, -1), io)).data as Preview;
}

async function prepare(p: Parsed, io: Io, run: Run, model: string, scope: string, book: Book, lines: Lines,
  askCopy: (copy: ConvertedCopy, workspace: Workspace | null) => Promise<Result>): Promise<Result | typeof ANEW> {
  const pin = pinOf(p), agreed = str(p, "agreed"), again = lines.again;
  const check = settings(asPerson(p));
  const here = theirs(p);
  const own = here ? ownCommand() : null;
  const step = (n: Next) => { io.signal?.throwIfAborted(); return run(n.argv.slice(1, -1), io); };
  let progress = book.read();
  if (progress?.over) return ANEW;
  // The yes to the lend was brought a moment ago, and the program that it started gets ready. Its code comes with its offer.
  const comes = await own?.offerComes(process.env, io.signal, Math.min(60, (io.waitCapS ?? 120) / 2) * 1000);
  if (comes) return lendComes(comes, again(agreed));
  let warns = progress?.warns ?? "";
  const preflight = async (): Promise<Result | undefined> => {
    const machine = (await run(["doctor"], io)).data as Report & { own_wall?: string };
    if (machine.gpu === null && str(p, "gpu") === "here") {
      const why = machine.checks?.find(c => c.id === "gpu")?.why ?? unreadAdvice(machine)?.join(" ");
      return stopped("no_gpu", ["No GPU was read on this computer. Run the same line on the computer that has it.",
        why && !why.startsWith("No GPU was read") && why].filter(Boolean).join(" "));
    }
    const warning = machine.checks?.find(c => c.id === "compiler" && c.result === "warn");
    // Only this warning can wait until lending. A second refusal from doctor still stops preparation.
    if (machine.own_run && warning?.why !== machine.own_run.says) {
      const says = machine.own_run.says.replaceAll(hereLine(), lineWords(p, ["gpu"], true));
      return stopped(machine.own_run.reason, personalNamed(p, own => says.includes(own) ? says : `${says} Then run ${own}.`) || says);
    }
    // Another type is no way on here: such a run is on their own GPU.
    if (!machine.gpu) return stopped("no_gpu", personalNamed(p, own => `No GPU was read on this computer. On the computer that has it, run ${own}.`)
      || "No GPU was read on this computer. Run the same line on the computer that has it.");
    if (!own) return stopped("not_open", "This installation cannot lend a GPU. Use the released CLI on the computer with your GPUs.");
    await own.publicCard(machine.gpu, process.env, io.signal);
    await holdsBoard({ ...p, words: ["check", model], flags: new Map(check) }, io.signal);
    let container = machine.own_wall === own.IN_CONTAINER;
    if (own.lentHere(process.env)?.what !== "offer") {
      // Doctor leaves out own_wall when a compiler is missing. The local check still gives the same warning.
      const result = await own.prepareHere({ ...io, onEvent(e) {
        if (e.event === "connect" && e.says === own.IN_CONTAINER) container = true;
        io.onEvent?.(e);
      } }, model).catch(backToPrepare(again(agreed)));
      if ((result.data as { resume?: Next }).resume) return result;
      if (!(result.data as { looked?: boolean }).looked) return no(result);
    }
    warns = [container && own.IN_CONTAINER, warning && `${warning.why} ${NEEDS_COMPILER}`].filter(Boolean).join(" ");
  };
  if (here && !progress) {
    const stop = await preflight();
    if (stop) return stop;
  }
  const d = await previewOf(p, io, run), body = previewDigest(d);
  if (progress && progress.body !== body) {
    if (progress.attempt || progress.wait || progress.ready) return stopped("review_required", "The computer or settings changed after Start was prepared. Check the original page and run.");
    if (here) {
      const stop = await preflight();
      if (stop) return stop;
    }
    progress = undefined;
  }
  const saved = localSignIn();
  const who = async (): Promise<Workspace> => {
    io.signal?.throwIfAborted();
    const result = await run(["whoami"], io);
    const { workspace } = result.data as { workspace: Workspace };
    if (!checkedWorkspaceId(workspace.id) || !workspace.slug || !SLUG.test(workspace.slug)) throw changedLogin();
    pinHolds(workspace.slug, pin);
    if (saved.id && saved.id !== workspace.id) throw sameWorkspace();
    return { id: workspace.id, slug: workspace.slug };
  };
  let w: Workspace | null = null;
  try { w = await who(); } catch (e) {
    if (!(e instanceof CliError) || !SIGNED_OUT.includes(e.code) || process.env.RIGHTNOW_TOKEN || e.data?.profile_selected) throw e;
    if (saved.signed_in === "unread") throw changedLogin();
  }
  const ended = !w && (!!saved.id || progress?.ended === true);
  const ask = [personalNamed(p), question(d, w && saved.id && saved.signed_in ? { ...w, slug: saved.signed_in } : w, ended, pin)].filter(Boolean).join(" ");
  const answer = (workspace: Workspace | null, text: string) => codeOf(book.number, JSON.stringify([scope, body, workspace?.id, text]));
  const asks = (): Result => {
    const code = answer(w, ask);
    // The local look is complete. An empty approval permits no service call with the model.
    book.save({ scope, body, approval: "", ended, ...(warns && { warns }) });
    return { command: "prepare", data: { state: "ask", ...(warns && { warns, next_step: WARN_FIRST }), say: ask }, ifYes: again(code) };
  };
  if (progress?.workspace && progress.workspace !== w?.id) {
    if (progress.wait || progress.attempt || progress.ready) throw sameWorkspace();
    book.forget();
    return stopped("other_workspace", "The sign-in changed. Start preparation again in the original workspace.");
  }
  if (!progress?.approval) {
    if (!agreed || (agreed !== answer(w, ask) && !(p.flags.has("converted-copy-of") && agreed === answer(w, COPY_QUESTION)))) {
      // A saved warning is a fact of an earlier moment: this computer is looked at again before it is said once more.
      if (here && progress?.warns) {
        const stop = await preflight();
        if (stop) return stop;
      }
      return asks();
    }
    progress = { scope, approval: agreed, body, workspace: w?.id };
    book.save(progress);
  } else if (agreed && agreed === progress.asked) {
    progress.described = agreed;
    book.save(progress);
  } else if (agreed && agreed !== progress.approval) {
    return stopped("review_required", "That answer belongs to a different question. Continue the original preparation.");
  }
  const state = progress;
  const save = () => book.save(state);
  const againStep = () => again(state.approval);
  if (w && !state.workspace) {
    if (!state.authorizing || state.authorizing !== store.signInName()) {
      book.forget();
      return stopped("workspace_unverified", "This sign-in did not answer the original authorization. Prepare again to confirm this workspace.");
    }
    state.workspace = w.id;
    save();
  }
  if (!w && !state.looked) {
    // Use the existing public check and its exact disclosure. It must never fall through to a signed request.
    const publicFlags = check.filter(([key]) => key !== "workspace");
    io.agentOrder!.publicOnly = true;
    let result: Result | undefined;
    try { result = await step(checkLine(p, publicFlags, { "body-sha256": d.body_sha256 })); }
    catch (e) { if (!(e instanceof CliError) || e.code !== "signed_out") throw e; }
    finally { delete io.agentOrder!.publicOnly; }
    const offered = result && copyOffered(result);
    if (offered) return askCopy(offered, w);
    const c = result?.data as (Check & { gpu_name_checked?: boolean; fit?: CandidateAnswer["fit"]; room?: CandidateAnswer["room"]; places?: CandidateAnswer["places"] }) | undefined;
    // Whether a recording may go, only the check of somebody who signed in says. So this leads there, and not to another GPU.
    const first = io.agentOrder!.recordFirst;
    if (first && !here) {
      book.forget();
      return { command: "prepare", data: { state: "ask", say: `${first} Is there a GPU in this computer, and may I look at it? That look sends nothing.` },
        ifYes: checkLine(p, settings(p).filter(([k]) => k !== "gpu" && k !== "count"), { gpu: "here" }, "prepare") };
    }
    if (first) {
      state.looked = true;
      save();
      return { command: "prepare", data: { state: "authorize", ...forPerson(c), say: `${first} ${signInSay(signInStep(heldSignIn(pin)))}` }, next: [againStep()] };
    }
    if (result && c && c.not_startable !== "sign_in" && c.not_startable !== "access" && c.gpu_name_checked !== false) {
      book.forget();
      return no(result);
    }
    const place = c?.places?.find(x => x.where === (here ? "theirs" : "ours"));
    // An open row elsewhere cannot make this setup startable. A possible fit is still a way forward.
    if (c?.fit?.verdict === "does_not_fit" && c.room?.word !== "may_fit" && !place?.may_fit) {
      book.forget();
      return stopped("does_not_fit", "This model does not fit on the selected GPUs. Check it on GPUs with more memory.");
    }
    if (place && !place.open) {
      book.forget();
      const other = c?.places?.find(x => x !== place && x.open);
      const types: Result = { command: "prepare", data: {}, next: [nextStep(["catalog"], null)] };
      if (here || !other) return stopped(place.why ?? "not_open", "A run cannot start on the selected GPUs here. rightnow catalog lists the types that can start one.", types);
      return stopped(place.why ?? "not_open", "RightNow cannot start this on its own GPUs now. Your own GPU of this type can start it. Is there one in this computer, and may I look at it? That look sends nothing. For one in another computer, run the same line there.",
        { ...types, ifYes: checkLine(p, settings(p).filter(([k]) => k !== "gpu" && k !== "count"), { gpu: "here" }, "prepare") });
    }
    const amount = place?.at_most_cents;
    state.looked = true;
    if (typeof amount === "number") state.amount = amount;
    save();
    // The agent must have the amount in hand before the call that opens the browser.
    if (c?.fit && state.amount !== undefined) {
      const say = `Fit: ${fitWords({ fit: c.fit, room: c.room })}. At most ${usd(state.amount)}. ${ESTIMATE_TEXT} ${signInSay(signInStep(heldSignIn(pin)))}`;
      return { command: "prepare", data: { state: "authorize", say, at_most_cents: state.amount }, next: [againStep()] };
    }
  }
  if (!w) {
    const held = heldSignIn(pin);
    const nameOf = (p: Pending) => store.pendingName("method" in p ? { link: p.link } : { link: p.verification_uri, code: p.user_code });
    const name = held && nameOf(held);
    // Nobody is signed in, so a page or a code that is over has bound nothing. The person gets a new one, and hears why.
    let anew = "";
    const over = () => {
      anew = `The sign-in from before ${ranOut() ? "ran out" : "has ended"}, so here is a new one. `;
      delete state.authorizing;
      delete state.authorizing_until;
    };
    const ranOut = () => state.authorizing_until !== undefined && state.authorizing_until <= Date.now();
    // The keeper can finish after this process ends. Remember its identity before the wait, never its link.
    // `made`: the sign-in made this one itself just now, which it does only once the one before is over.
    const remember = (name: string | null, made = false) => {
      if (name && state.authorizing && state.authorizing !== name && (made || ranOut())) over();
      if (!name || (state.authorizing && state.authorizing !== name)) { book.forget(); throw changedLogin(); }
      state.authorizing = name;
      const shown = store.readPending();
      if (shown && nameOf(shown) === name) state.authorizing_until = answerableUntil(shown);
      save();
    };
    if (name) remember(name);
    else if (state.authorizing) { over(); save(); }
    const told = io.onEvent;
    io.onEvent = e => {
      if (e.event === "sign_in_waits" && typeof e.link === "string") remember(store.pendingName({ link: e.link, ...(typeof e.code === "string" && { code: e.code }) }));
      told?.(e);
    };
    const wait = Math.min(JSON_BROWSER_WAIT_S, io.waitCapS ?? JSON_BROWSER_WAIT_S);
    let login: Result;
    try {
      io.signal?.throwIfAborted();
      // Without a wait of its own the sign-in decides: a code its person has not seen comes back at once, a page that opened is waited on.
      login = await run(["login", ...(held ? ["--wait", String(anew ? 0 : wait)] : []), ...(held && "device_code" in held ? ["--device"] : []), ...(pin ? ["--workspace", pin] : [])], io);
    } catch (e) {
      if (e instanceof CliError && e.exit === "auth") book.forget();
      throw e;
    }
    const a = login.data as { state: string; workspace?: { id: string }; already?: boolean };
    if (a.state === "pending" && login.human?.action === "approve_terminal") {
      remember(store.pendingName(login.human), (a as { new_code?: unknown }).new_code === true);
      const next = againStep(), human = { ...login.human, say: anew + login.human.say, ...waitFor(next) };
      // Its person has seen no page: the turn ends with the code or the link, and the line for after their press waits there.
      if (human.code || (a as { resume?: unknown }).resume) { const say = unseenSay(human).replace(/\r?\n+/g, " "); return { command: "prepare", data: { state: "authorize", say,
        resume: next, next_step: `Write data.say to your person now and end your turn. ${ONCE_PRESSED}` }, human: { ...human, say } }; }
      return { command: "prepare", data: { state: "authorize", say: human.say.replace(/\r?\n+/g, " ") }, human, next: [next] };
    }
    if (a.state !== "signed_in" || a.already) { book.forget(); return no(login); }
    w = await who();
    if (state.authorizing && state.authorizing !== store.signInName()) throw changedLogin();
    if (a.workspace?.id !== w.id) { book.forget(); throw sameWorkspace(); }
    state.workspace = w.id;
    save();
  }
  if (state.ready) {
    const count = state.checked?.candidates?.[0]?.gpu_count ?? state.checked?.count;
    const late = !!state.until && state.until <= Date.now();
    const moved = !!state.code && (!count || own?.preparedCode(w.id, count) !== state.code);
    if (!late && !moved) return state.ready;
    // The person can have pressed Start meanwhile. The page says so itself, and nothing is made again before it was asked.
    const seen = await watchPage(book, Object.assign({ ...io }, { waitCapS: GLANCE_S }), run, lines);
    const told = seen.data as { start_state?: string; start_unconfirmed?: boolean };
    // A page that ended holds nobody up: the same line asks again, and says that it did.
    if (late && !seen.human && (told.start_state === "pending" || told.start_unconfirmed)) return ANEW;
    if (told.start_state !== "pending" || seen.human) return seen;
    // The same page stays. This computer is lent again, or its new code is shown. Until then each call looks at the page first.
  }
  let page: Result | undefined;
  if (!state.checked) {
    let checked: Result, unasked: string | undefined;
    const named = io.agentOrder!;
    try { checked = await step(checkLine(p, check, { "workspace-id": w.id, "body-sha256": d.body_sha256 })); } catch (e) {
      if (!named.onNoList) throw e;
      // RightNow's list holds no such GPU, and nothing was asked about it. Described by its driver it can start, and what that sends was in no question yet.
      const fact = CARD_DIFFERENCE[named.onNoList];
      delete named.onNoList;
      named.described = sent => {
        const says = question({ ...d, ask: sent }, w, false, pin), code = answer(w, says);
        if (code === state.described) return true;
        [unasked, state.asked] = [says, code];
        return false;
      };
      try { checked = await step(checkLine(p, check, { "workspace-id": w.id })); } catch (e) {
        if (unasked === undefined) throw e;
        save();
        return { command: "prepare", data: { state: "ask", say: `${fact}. ${unasked}` }, ifYes: again(state.asked) };
      } finally { delete named.described; }
    }
    const offered = copyOffered(checked);
    if (offered) return askCopy(offered, w);
    const c = checked.data as Check;
    if (c.this_computer && here) return stopped("this_computer", c.this_computer.says);
    const start = checked.next?.find(n => n.tool === "rightnow_optimize" && n.arguments["start-only"] === true && n.arguments["workspace-id"] === w!.id);
    if (checked.human?.action === "start_run" && checked.next?.some(n => n.arguments["start-attempt"])) {
      page = checked;
      state.checked = c;
    }
    else if (named.plainPage) {
      state.plain = named.plainPage;
      state.gpus = state.plain.gpus;
      state.checked = { ...c, at_most_cents: state.plain.at_most_cents, count: state.plain.count };
      save();
    }
    else if (!start || c.startable !== true || c.at_most_cents === undefined || !io.agentOrder!.terms) {
      book.forget();
      return await recording(checked, named.recordFirst, p, w.id) ?? no(checked);
    }
    if (start) {
      const gpus = checked.next?.find(n => n.argv[1] === "connect")?.arguments.gpus;
      state.gpus = typeof gpus === "string" ? gpus : undefined;
      state.checked = c;
      state.terms = io.agentOrder!.terms;
      state.last = io.agentOrder!.last;
      state.start = start.arguments;
      save();
    }
  }
  const c = state.checked ?? page!.data as Check;
  if (here) {
    const count = c.candidates?.[0]?.gpu_count ?? c.count;
    if (!own || !count) return no({ command: "prepare", data: c });
    const code = own.preparedCode(w.id, count);
    if (!code) {
      const repo = sameModel(model, c.model) ? c.model : model;
      const lend = await own.prepareHere(io, repo, { workspace: w.id, count, gpus: state.gpus, between: d.for_start_page?.between, revision: d.body.hf_revision }).catch(backToPrepare(againStep()));
      if ((lend.data as { resume?: Next }).resume) return lend;
      const q = lend.data as { question?: string; card?: string; says?: string; until_utc?: string };
      const next = lend.ifYes ?? lend.next?.[0];
      if (!q.question || next?.argv[1] !== "connect" || !next.arguments.agreed) return no(lend);
      const price = c.at_most_cents !== undefined && c.at_most_cents !== state.amount && `At most ${usd(c.at_most_cents)}. ${ESTIMATE_TEXT}`;
      const say = [repo !== model && hubNameLine(repo), bool(p, "personal") && str(p, "gpu") !== "here" && PERSONAL, q.says, price, PYTHON, q.until_utc && `The default lend ends at ${q.until_utc}.`].filter(Boolean).join(" ").replace(/\r?\n+/g, " ");
      return { command: "prepare", data: { state: q.card ? "lend" : "ask", ...(q.card && { card: q.card }), question: q.question, say, until_utc: q.until_utc,
        resume: againStep(), next_step: AFTER_LEND }, ifYes: next };
    }
    state.code = io.agentOrder!.machineCode = code;
  }
  if (state.plain) {
    const { link, revision, kit, connect, fixed, until, card } = state.plain;
    page = { command: "prepare", data: c, human: { action: "start_run", link, wait_command: "", say: startPageSay(link, false, revision, kit, plainPage(!!state.plain.otherMemory), connect, "", "", false, fixed, state.code, c.last_start) } };
    state.until = until ?? undefined;
    state.ready = ready(w, d, c, page, lines.watch, state.code, card);
    save();
    return state.ready;
  }
  if (!page) {
    io.agentOrder!.terms = state.terms;
    io.agentOrder!.last = state.last;
    io.agentOrder!.attempt = hash => {
      if (state.attempt && state.attempt.hash !== hash) throw usage("The reviewed Start changed. Check the original page.");
      state.attempt ??= { hash, value: newStartAttempt() };
      save();
      return state.attempt.value;
    };
    page = await step(pageLine(state.start!, w.id, false));
    const offered = copyOffered(page);
    if (offered) return askCopy(offered, w);
  }
  const wait = page.next?.find(n => n.arguments.wait && n.arguments["start-attempt"]);
  if (!wait || page.human?.action !== "start_run") {
    // The page has another word for the kit's last start, and nothing was submitted. The next preparation checks anew.
    if (!state.attempt && state.last && !io.agentOrder!.last) book.forget();
    return no(page);
  }
  state.wait = wait.arguments;
  state.until = io.agentOrder!.pageUntil;
  state.ready = ready(w, d, c, page, lines.watch, state.code);
  save();
  return state.ready;
}
