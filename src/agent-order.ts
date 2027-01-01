import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiBase, byDeadline, onlyRoutes } from "./api/client.ts";
import { authorizeWords, bodySha, sureFit } from "./ask-first.ts";
import { typedSlug } from "./core/workspace-words.ts";
import { LAST_SECONDS_MS } from "./auth/login.ts";
import { current } from "./auth/session.ts";
import { store, type Pending } from "./auth/store.ts";
import { chosenCopy, COPY_GONE, COPY_QUESTION, copyFlags, copyIsGone, copyOffered, type ConvertedCopy } from "./converted-copy.ts";
import { copyTaken } from "./copy-taken.ts";
import { CHECKED_STEP, checkedOf } from "./checked.ts";
import type { Command } from "./commands.ts";
import { hostLabel } from "./core/agent.ts";
import { bool, num, only, parse, str, type Parsed } from "./core/args.ts";
import { askedWhen, askingOf, CODE, codeOf, stillOpen, usedUp } from "./core/asking.ts";
import { realClock } from "./core/clock.ts";
import { ERRORS } from "./core/codes.ts";
import { CliError, SIGNED_OUT, usage } from "./core/errors.ts";
import { lastStartWords, saysLastStart, withoutLastStart, type LastSaid } from "./core/last-start.ts";
import { ONCE_PRESSED, signInSay, startPageSay, unseenSay } from "./core/human.ts";
import { usd } from "./core/money.ts";
import { asTask, awayLine, awayStep, carriesYes, event, fitsAnswer, humanWaitLine, nextLine, nextStep, ownLine, runnable, waitFor, type AgentEvent, unreadSignIn, type Io, type Next, type PlainPage, type Result } from "./core/output.ts";
import { LENT_GET } from "./core/packages.ts";
import { checkedWorkspaceId, expectedWorkspace, pinOf, selectedRunModel, SLUG } from "./core/read-workspace.ts";
import { typedKind } from "./gpu-spelling.ts";
import { seenList } from "./known-words.ts";
import { lookList } from "./look.ts";
import { generalGpuAdvice, gpuStandsHere, unreadAdvice, type Report } from "./machine/doctor.ts";
import { LEVEL_ASK, levelName, levelOf, levelQuestion, levelSays, type Level, type LevelRow, ULTRA_TARGET } from "./level.ts";
import { isModelId, modelOfLink } from "./machine/hf.ts";
import { hubName, hubNameLine, sameModel } from "./model-check.ts";
import { modelsCommand } from "./models/road.ts";
import { RECORD_PAIR } from "./one-face.ts";
import { candidateWords, fitWords, GPU_KIND, optionThere, type CandidateAnswer } from "./one-job.ts";
import { placeSwitches, rootFirst, typedSpot, unplaced } from "./place.ts";
import { hereLine, RENT_GPU, systemHeld } from "./own/able.ts";
import { foldersOpen, ownCommand, programRoad } from "./own/road.ts";
import { asPerson, type inProcess } from "./person-order.ts";
import { copyParsed, personHere } from "./profiles/profiles.ts";
import { COUNTS_MS, readShopNow, shutSays, type ShopNow } from "./shop-now.ts";
import { signInDay } from "./sign-in-day.ts";
import { CARD_DIFFERENCE, checkLine, ESTIMATE_TEXT, holdsBoard, JSON_BROWSER_WAIT_S, LATE, localSignIn, meantFlag, closedOrderFolder, folderAdvice, folderSays, modelPath, ORDERED_FOR, pinHolds, requireVisibleCount, takesFolders, validatePreparation, wishesHeld, within, type CheckData } from "./remote.ts";
import { newStartAttempt, PAGE_OPENED, validStartAttempt } from "./start-return.ts";

// Opt in by name. No future option on check, connect or optimize becomes an input here.
const SETTINGS = ["gpu", "count", "revision", "converted-copy-of", "target-ms", "at-load", "usual-load", "brief", "answers", "focus", "sizes",
  "preference", "half-precision", "shared-card", "level", "personal", "own", "ours", "between", "workspace", "workspace-id"];
/**
 * Everything that preparing may ask RightNow for, in every option and every state: who is signed in and the sign-in itself, the
 * list, the check, the Start page and what became of it. An order, a lent computer, a payment and a file are not on it, so
 * api/client.ts sends none of them from here, whatever a step says.
 */
export const PREPARE_ROUTES = /^(?:GET \/(?:me|catalog|look|starts\/[0-9a-f]{32}|optimizations(?:\?[^#]*|\/[0-9a-f-]+(?:\/(?:detail|events)(?:\?[^#]*)?)?)?)|POST \/(?:look|check|starts|par|token(?:\/refresh|\/revoke)?|device\/(?:code|token)))$/;
/** With --watch it only reads: the page's status and that one run, never the workspace's list of runs, beside the public list of GPU types and keeping the sign-in that is there. */
export const WATCH_ROUTES = /^(?:GET \/(?:me|catalog|starts\/[0-9a-f]{32}|optimizations\/[0-9a-f-]+(?:\/(?:detail|events)(?:\?[^#]*)?)?)|POST \/token\/refresh)$/;
export function prepareCommand(check: Command, run: ReturnType<typeof inProcess>): Command {
  const numbers = check.params.filter(param => SETTINGS.includes(param.name) && param.type === "number");
  return {
    words: ["prepare"], readOnly: false, sendsOut: true,
    summary: "Prepare Start without ordering or paying. Follow next when offered. Use data.resume after they act. Only run data.if_yes with approval. --watch follows Start and the run.",
    params: [
      ...check.params.filter(p => p.name === "model" || SETTINGS.includes(p.name)).map(p => ({ ...p, required: false,
        ...(p.name === "gpu" && { description: "One GPU type, or here to check this computer and use its GPUs." }),
        ...(p.name === "count" && { description: "GPU count. Defaults to one for a named type and the local count for here." }),
      })),
      { name: "agreed", type: "string", generated: true, description: "Only from data.if_yes, after a yes to the whole question. Valid here for one preparation within 24 hours." },
      { name: "watch", type: "boolean", description: "With the same model and settings: read that Start page, then its run. It only reads. Repeat the same call while it waits." },
    ],
    booleans: ["personal", "own", "ours", "watch"],
    run: async (p, io) => {
      // Use the same spelling for the saved question as for its returned CLI and MCP steps.
      // Validate before conversion so rounding cannot turn a different request into the same one.
      const flags = placeSwitches(p);
      for (const { name, numeric } of numbers) {
        if (numeric && flags.has(name)) flags.set(name, String(num(p, name, numeric.minimum, numeric.maximum ?? Infinity)));
      }
      const result = await agentOrder(copyParsed(p, { flags }), io, run);
      return io.json ? result : inTerminal(result, io);
    },
  };
}

/** An order to a coding agent: it names a member of the answer, its next step, or the person whom the agent speaks to. */
const TO_AGENT = /\bdata\.[a-z_]|\b(?:the|your) person\b|\b(?:run|follow|use|in) next\b|\bend your turn\b|\bask (?:them|which|whether)\b|^Ask before\b|\bif they\b|\btheir (?:yes|confirmation|word)\b/i;
/**
 * What is told to an agent, as whoever sits at the terminal reads it. What they are asked to do is said to them, a member that holds words
 * is those words, and every other order to the agent falls away: its line stands below.
 */
export function asPersonReads(text: string, data: object = {}): string {
  const out: string[] = [], add = (s: string) => { if (s && !out.join(" ").includes(s)) out.push(s); };
  for (const said of text.split(/(?<=[.!?])\s+/)) {
    const told = said.replace(/^(?:Tell|Show) the person (?:first|this too|this): /, ""), does = /^(?:Ask|Tell) the person to ([a-z])(.*)$/s.exec(told);
    const one = does ? does[1]!.toUpperCase() + does[2]!.replace(/\btheir\b/g, "your").replace(/\bthey\b/g, "you") : told;
    if (!TO_AGENT.test(one)) { add(one); continue; }
    for (const [, path] of one.matchAll(/\bdata\.([a-z_]+(?:\.[a-z_]+)*)/g)) {
      const value = path!.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | null | undefined)?.[key], data);
      if (typeof value === "string" && /\s/.test(value) && !TO_AGENT.test(value)) add(value);
    }
  }
  return out.join(" ");
}

/** An agent asks its person for leave. At the terminal there is no "I": the same question names what the command does. */
const asCommand = (text: string): string => text.replace(/, and may I ([a-z])/g, (_, first: string) => `? ${first.toUpperCase()}`)
  .replace(/\bMay I ([a-z])/g, (_, first: string) => first.toUpperCase()).replaceAll("I would send only this:", "It sends only this:");
/** A person sees the question and its exact command, never the agent's JSON instructions.
 * The terminal already prints the browser link, code and follow-up for a human action. */
function inTerminal(result: Result, io: Io): Result {
  const { state, reason, warns, card, say, question, resume, missing, if_no, if_level } = result.data as {
    state?: string; reason?: string; warns?: string; card?: string; say?: string; question?: string; resume?: Next; missing?: object; if_no?: Next; if_level?: Partial<Record<Level, Next>>;
  };
  if (result.human) return result.text !== undefined ? result : { ...result, text: state === "ready" ? result.human.say : "" };
  // A recording can be reviewed in a second shell. Do not shorten its workspace ID away.
  const line = (step: Next) => humanWaitLine(state === "record" ? ownLine(...step.argv.slice(1)) : nextLine(step, true), io);
  const told = result.text ?? (say && asCommand(say)), text = told && state !== "record" && TO_AGENT.test(told) ? asPersonReads(told, result.data as object) || "This can't go on here yet." : told;
  if ((!text && !question) || (result.text !== undefined && state !== "record" && state !== "stopped")) return result;
  const next = result.next?.[0], yes = result.ifYes ?? (state === "record" && next?.argv[1] === "models" ? next : undefined), record = (result.data as Check).record;
  const lines = [warns, card, state === "waiting" ? text?.replace("Use next to keep watching.", "Run the command below to keep watching.") : text, question];
  // What is missing here is installed first, and a run goes on without it too: each answer has its own line.
  if (yes && missing && if_no) lines.push("Once it is installed, run:", line(yes), "To go on without it, run:", line(if_no));
  else if (yes && if_level) for (const [level, step] of [["default", yes], ...Object.entries(if_level)] as [Level, Next][]) lines.push(`For ${levelName(level)}, run:`, line(step));
  else if (yes && runnable(yes)) {
    const connect = yes.argv[1] === "connect" && resume;
    lines.push(connect && state === "lend" ? "Only if you agree to connect these GPUs, run:" : "Only if you agree, run:", line(yes));
    if (yes.argv[1] === "models") lines.push(modelsCommand()!.RECORD_HERE,
      "This checks availability online and writes a Python recorder here. It sends no model name or recording.",
      "For your own Python program, use --program theirs. For an example, use --program example instead.");
    if (resume && !resume.run_on && runnable(resume) && line(resume) !== line(yes)) lines.push(connect
      ? "When the computer is getting ready or shows a code, continue in another terminal on this computer. If the first command is still running, keep it open."
      : "Then continue with:", line(resume));
  } else if (state === "record" && resume?.argv[1] === "check" && resume.arguments["dry-run"] && runnable(resume)) {
    lines.push("After the recording finishes, preview it locally:", line(resume));
  } else if (state === "stopped" && (!result.text || result.text === say) && resume?.tool === "rightnow_prepare" && runnable(resume)) {
    lines.push(reason === "interrupted" ? "To continue when you are ready:" : "After fixing this, continue with:", line(resume));
  } else if (next && runnable(next) && (!carriesYes(next) || next.tool === "rightnow_prepare") && state !== "stopped") {
    lines.push("Next:", line(next));
  }
  if (record && yes?.argv[1] !== "models") lines.push("After a signed-in check allows recording:", humanWaitLine(record.line, io), modelsCommand()!.RECORD_HERE);
  return { ...result, text: lines.filter(Boolean).join("\n") };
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
type Check = Partial<CheckData> & { requested_revision?: string; candidates?: CandidateAnswer[]; gpu_says?: string; wish_says?: string; this_computer?: { reason: string; says: string }; review_required?: boolean; start_unconfirmed?: boolean };
const forPerson = (c?: Check) => typeof c?.says?.fact === "string" ? { says: c.says, ...(c.record && { record: c.record }), ...(c.also && { also: c.also }), ...(c.also_left_out && { also_left_out: c.also_left_out }) } : {};

/**
 * How the sign-in comes, before the yes. Which of the two it is stands in the answer after the yes: an agent asks from inside
 * its sandbox and goes on outside of it, and a question that differed there would be asked twice.
 */
const SIGN_IN_WAYS = "A page opens here, or you get an address to open.";

/** Said before the question while no run starts: with a yes the model is still checked, and the page waits for the hour. */
const PAGE_LATER = "The Start page opens once RightNow takes new runs again. Repeat the same line then.";
/** Whether a run starts right now, by RightNow's public list. That look carries neither the model nor the workspace, and a list that does not come in a moment says nothing. */
async function shopToday(signal?: AbortSignal): Promise<ShopNow | undefined> {
  const seen = seenList(Date.now(), COUNTS_MS)?.list;
  if (seen) return seen.shopNow;
  const list = await lookList(apiBase(), AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(3_000)])).catch(() => null);
  return list ? readShopNow(list) : undefined;
}

function question(d: Preview, w: Workspace | null, ended: boolean, pin: string | null): string {
  const page = d.for_start_page;
  const settings = [page?.answers && `answers ${page.answers}`, page?.usual_load && `usual load ${page.usual_load}`, page?.between].filter(Boolean);
  return [
    `May I check fit and cost with RightNow and prepare the Start page${w || pin ? ` in your workspace${typedSlug(w?.slug ?? pin) ? ` ${w?.slug ?? pin}` : w ? ` (ID ${w.id})` : ""}` : " in the workspace you authorize"}?`,
    [d.link_says, d.ask].filter(Boolean).join(" "),
    `The page can receive these settings and the check result${settings.length ? `, with ${settings.join(", ")}` : ""}.`,
    ...(!page?.answers ? ["The Start page uses the default from the check, otherwise identical answers. You can choose with --answers."] : []),
    ...(!w ? [`${ended ? "Your sign-in ended. " : ""}${SIGN_IN_WAYS} ${authorizeWords(hostLabel())}`] : []),
    ...(d.body.runs_on === "theirs" ? [PYTHON] : []),
    "It starts nothing and costs nothing.",
  ].join(" ");
}

/** What a check's stop names in its step: who pays and what is missing, the page with this very setup, and the setups that can start. Each is told as the check told it. */
const NAMED = ["resume", "checks", "reopens_utc", "start_open", "missing_cents", "pay_cents", "pass_by", "start_url", "payer_link"];
/** The steps of a stop. One that only reads stands in next. One that carries a yes, signs in, lends or leads to Start waits for the person's word. */
function onwards(r?: Result): Pick<Result, "next" | "ifYes"> {
  const steps = r?.next ?? [], waits = (n: Next) => carriesYes(n) || ["connect", "optimize", "login", "models", "upgrade"].includes(n.argv[1]!) ||
    (n.argv[1] === "check" && !n.arguments["dry-run"]);
  const next = steps.filter(n => !waits(n)), ifYes = r?.ifYes ?? steps.find(waits);
  return ifYes ? { ifYes } : next.length ? { next } : {};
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
  // While a run also starts from their own program, whatever waits for the person's yes is a question and no refusal. An agent that is told to wait at a stop asks it.
  const asks = !!r?.ifYes && programRoad() !== null;
  // A terminal writes the line of such a question itself, under what is said (inTerminal).
  return { command: "prepare", ...(!asks && { exit: r?.exit ?? "refused", text: say }),
    data: { state: asks ? "ask" : "stopped", reason, say, next_step, ...Object.fromEntries(named), ...forPerson(c), ...(checked && { checked }), ...(c?.open_order_id && { open_order_id: c.open_order_id }),
      ...(c?.review_required && { review_required: true }), ...(c?.start_unconfirmed && { start_unconfirmed: true }) },
    ...(r?.human && r.human.action !== "start_run" && { human: r.human }), ...onwards(r) };
}

/** A fact of this computer ends with this computer's number, whoever read it, as rightnow connect ends. Only a word of RightNow that nobody could read is the network's. */
const hereExit = (reason: string) => reason === "word_unread" ? "network" as const : "machine" as const;

const AFTER_LEND = "Show the person data.card and data.say, where given, then data.question whole, word for word, and end your turn. Never answer for them. Only with their yes run data.if_yes.argv on the GPU computer. " +
  "With no shell there, give them that command and wait for them to confirm its status. Keep a running call open. Show any new question and wait for its own yes. Use data.resume at getting_ready or offered, even before a code appears.";
/** The program that lends this computer still gets ready, so the same line looks again. Or it ended with an answer of its own: a question of it is shown like the one before the lend. */
function lendComes(r: Result, line: Next, again: Lines["again"]): Result {
  const { state, says = "", card, question, until_utc, reason, next_step, missing, agreed } = r.data as { state?: string; says?: string; card?: string; question?: string; until_utc?: string; reason?: string; next_step?: string; missing?: object; agreed?: string };
  const say = says.replace(/\r?\n+/g, " ");
  // A run goes on without what is missing, so this question has a line for each answer, and both are lines of this command.
  if (missing && question && agreed) return { command: "prepare", data: { state: "ask", ask: question, question, say, missing, if_no: asTask(again(agreed)), resume: again(), next_step }, ifYes: again() };
  if (state === "getting_ready") return { command: "prepare", data: { state, say }, next: [line] };
  if (question && r.ifYes) return { command: "prepare", data: { state: card ? "lend" : "ask", ...(card && { card }), question, say, until_utc, resume: line, next_step: AFTER_LEND }, ifYes: r.ifYes };
  const detail = say || r.text || "This computer is not offered.";
  return stopped(reason ?? state ?? "unknown", [detail, next_step, "Once this is resolved run data.resume."].filter(Boolean).join(" "),
    { ...r, next: undefined, ifYes: undefined, data: { ...r.data as object, resume: line } });
}

/** The program that lends names its own command as the way on. Nobody ran that one here, and it knows neither the model nor the page. */
const backToPrepare = (line: Next) => (e: unknown): Result => {
  // A release without that road holds no line of it, so its command is not spelled out here.
  const own = /run rightnow c\w+ again/g;
  if (!(e instanceof CliError) || (!e.data?.resume && !e.hint?.match(own))) throw e;
  const say = [e.message, e.hint?.replaceAll(own, "run the same line again")].filter(Boolean).join(" ");
  const r = stopped(String(e.data?.reason ?? e.code), say, { command: "prepare", data: e.data ?? {}, exit: e.exit });
  return { ...r, data: { ...r.data as object, ...(Array.isArray(e.data?.reasons) && { reasons: e.data.reasons }), resume: line,
    next_step: "Tell the person data.say. Wait for their confirmation, then run data.resume." } };
};

/** Only the check can say whether the recording can go with this setup. */
const RECORD_ON = "Follow the check's answer. Do not run this line again.";
async function recording(r: Result, first: string | undefined, p: Parsed, workspace: string): Promise<Result | undefined> {
  const line = first && (r.ifYes?.argv[1] === "models" ? r.ifYes : r.next?.find(n => n.argv[1] === "models"));
  if (!line) return;
  const models = modelsCommand();
  if (!models) return;
  const record = await models.recordFor(models.carrying(line, { "workspace-id": workspace })), found = "modified" in record, waits = "waits" in record;
  // The recorder can work locally even when the check cannot take this pairing.
  if ((found || waits) && first?.includes(RECORD_PAIR)) {
    const say = found ? `A recording for this model and commit is here. ${RECORD_PAIR} The recording stays on this computer.`
      : `${RECORD_PAIR} If you make a recording, keep it on this computer.`;
    const road = programRoad();
    if (road) return { command: "prepare", ifYes: road.write(), data: { state: "ask", question: road.QUESTION, say: `${say} ${road.YOURS}`, next_step: `Do not send the recording. ${road.STEP}` } };
    return { command: "prepare", text: say, data: { state: "record", say, next_step: "Tell the person data.say. Do not send the recording." } };
  }
  const next = found || waits ? checkLine(copyParsed(p, { words: ["check", record.model] }),
    settings(asPerson(p)).filter(([key]) => !["revision", "workspace"].includes(key)),
    { revision: record.revision, call: waits ? record.waits : record.file, "workspace-id": workspace, "dry-run": true }) : record.next;
  // Anybody can write such a file, a cloned project too. Only the note of this computer says that it was made here.
  const asks = found && !record.noted;
  const typed = modelOfLink(p.words[1]!)?.model ?? p.words[1], named = (r.data as Check).model;
  const priority = (r.data as { record_first?: boolean }).record_first === true;
  if (priority && !found && !waits) {
    const { say, notes, next_step } = r.data as { say: string; notes: string[]; next_step: string };
    return { command: "prepare", text: first, next: [next], data: { state: "record", say, notes, next_step: `${next_step} ${RECORD_ON}` } };
  }
  const recorded = found ? `A recording for this model and commit is here: ${record.file}. The file was last changed at ${record.modified}.${asks ? " This computer has no note that it was made here. Is it yours?" : ""}` : waits ? "Run your program once to its end. Then I go on with its recording." : first;
  const say = [typed !== named && sameModel(typed, named) && hubNameLine(named), waits && priority ? "Start your program twice with the same inputs. Let it finish each time." : recorded].filter(Boolean).join(" ");
  const step = waits ? priority ? "Tell the person data.say. Then run data.resume." : models.runFirst() : !found ? models.missingStep() : `${asks ? "Ask the person data.say and end your turn. If it is theirs, run data.if_yes to preview the recording. If it is not, they move the file away and you run this line again." : "Run next to preview the recording."} Show it whole and wait for their yes before sending it.`;
  const places = (r.data as { places?: CandidateAnswer["places"] }).places;
  const answer = (show: boolean): Result => ({ command: "prepare", text: say, ...(asks || (!found && !waits) ? { ifYes: next } : !waits && { next: [next] }),
    // Where a recording is here already, "let it record one" is not what comes next.
    data: { state: "record", say, ...(waits && { resume: next }), ...(!found && !waits && { ...forPerson(r.data as Check), record: { line: nextLine(next, true) } }), ...(show && { places }), next_step: [show && "Show the rows in data.places as given.", step, RECORD_ON].filter(Boolean).join(" ") } });
  const full = answer(!!places?.length);
  return fitsAnswer(full) ? full : answer(false);
}

/** The model starts from the person's own program: that is a question to them, not an end, whichever way the check said it. */
export function programAsks(data: unknown, yes: Next | null | undefined, text = "", step?: string): Result | null {
  const road = data as { program_road?: boolean; question?: string; next_step?: string } | undefined;
  return road?.program_road && road.question && yes ? { command: "prepare", text, ifYes: yes, data: { state: "ask", question: road.question, say: road.question, next_step: road.next_step ?? step } } : null;
}

function no(r: Result): Result {
  const c = (r.data ?? {}) as Check;
  // An older Check can offer an order instead of a Start page. A yes to
  // prepare only covers review, even when a caller has no interactive shell.
  if (r.command === "check" && [...(r.next ?? []), r.ifYes].some(n =>
    n?.argv[1] === "optimize" && !n.arguments["start-only"] && !n.arguments["start-attempt"])) {
    return stopped("review_required", "This check cannot prepare a Start page. Nothing was submitted. Review the request in the original workspace.",
      { command: "prepare", data: { review_required: true, checked: checkedOf(c) } });
  }
  const road = programAsks(r.data, r.ifYes, r.text);
  if (road) return road;
  const reason = c.start_stop ?? c.why_exact ?? c.why ?? c.not_yet ?? c.not_startable ??
    (c.start_unconfirmed ? "start_unconfirmed" : c.open_order_id ? "open_run" : c.review_required ? "review_required" : "unknown");
  // Prepare starts again at its own preview. Never offer the raw replacement check alongside it.
  if (copyIsGone(r)) return stopped(reason, COPY_GONE, { command: r.command, data: c });
  return stopped(reason, c.next_step ?? "Review this check in the original workspace. Do not submit again.", r);
}

type Progress = {
  scope: string; workspace?: string; approval: string; body: string;
  looked?: boolean; authorizing?: string; amount?: number; ended?: boolean;
  /** Check the container again when the person returns to the question. */
  container?: boolean;
  /** Until when the sign-in in `authorizing` can be answered. */
  authorizing_until?: number;
  checked?: Check; terms?: string; last?: LastSaid; start?: Next["arguments"]; gpus?: string;
  attempt?: { hash: string; value: string };
  /** The numbers in the lending question can differ from the check's suggestion. */
  shownGpus?: string;
  wait?: Next["arguments"]; ready?: Result; code?: string;
  /** The registered reference and the price can end at different times. Neither says what happened to a press. */
  until?: number; priceUntil?: number;
  run?: Next["arguments"]; over?: true;
  /** For a GPU that is on no list of RightNow's: the code of the question that describes it, the yes to that one, and its Start page. */
  asked?: string; described?: string; plain?: PlainPage; offered_at?: number;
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
type Lines = { again: (code?: string) => Next; watch: Next; there: Next; /** On their own GPUs, for whom these settings order the run. */ whose?: "personal" | "own" };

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
    if (saved.data?.scope !== scope || saved.proof !== seal(saved.data)) return;
    return finiteTimes(saved.data);
  }
  // Older journals can hold JSON null. Verify their seal before normalizing them.
  function finiteTimes(data: Progress) {
    if (!Number.isFinite(data.offered_at)) delete data.offered_at;
    if (!Number.isFinite(data.authorizing_until)) delete data.authorizing_until;
    if (!Number.isFinite(data.until)) delete data.until;
    if (!Number.isFinite(data.priceUntil)) delete data.priceUntil;
    if (data.plain && !Number.isFinite(data.plain.until)) delete data.plain.until;
    return data;
  }
  function save(data: Progress) {
    signal.throwIfAborted();
    if (!stillOpen(file + ".ask", number)) throw usage("This preparation expired. Check the original workspace and run.");
    finiteTimes(data);
    const temp = file + "." + randomUUID();
    writeFileSync(temp, JSON.stringify({ data, proof: seal(data) }), { mode: 0o600, flag: "wx", flush: true });
    renameSync(temp, file);
  }
  return { read, save, number, since: () => askedWhen(file + ".ask"), forget() { signal.throwIfAborted(); usedUp(file); usedUp(file + ".ask"); } };
}

// A saved step is data. Rebuild only one checked invitation or its bound status read, never dispatch stored argv.
function pageLine(args: Next["arguments"], workspace: string, watch: boolean): Next {
  const { model, ...flags } = args;
  const allowed = [...SETTINGS, "check-sha256", "start-sha256",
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
async function watchPage(book: Book, io: Io, run: Run, lines: Lines, progress = book.read()): Promise<Result> {
  if (progress?.plain && progress.ready && progress.workspace && !progress.run) {
    const seen = await watchHere(progress, io);
    if (seen === null) return stopped("start_unconfirmed", "This computer cannot confirm the result. Keep waiting on the original Start page. Do not submit again.",
      { command: "prepare", data: { start_unconfirmed: true, review_required: true } });
    if (seen === PAGE_GONE) {
      book.forget();
      return { command: "prepare", data: { state: "ended", start_state: "ended", say: seen } };
    }
    if (typeof seen === "string") {
      if (seen === LEND_GONE) return { command: "prepare", data: { state: "stopped", say: seen, start_unconfirmed: true, next_step: seen } };
      if (seen === OTHER_PAGE) return { command: "prepare", data: { state: "waiting", say: seen, start_unconfirmed: true,
        next_step: "Keep waiting on the original Start page for the result. Do not submit again." } };
      return { command: "prepare", data: { state: "waiting", start_state: "pending", say: seen }, next: [lines.watch] };
    }
    // The offer can disappear during the first read. Save its one scoped ID
    // before waiting so a retry cannot attach to a later offer.
    progress.run = seen;
    delete progress.ready;
    book.save(progress);
  }
  if (!progress || !(progress.wait || progress.run) || !progress.workspace) return stopped("no_page",
    "No saved Start page matches these settings here. Check the original workspace first. If you pressed Start, follow the exact run ID. Do not press Start again. Only if no run started, repeat the command without --watch.");
  const line = progress.run ? runLine(progress.run, progress.workspace) : pageLine(progress.wait!, progress.workspace, true);
  if (lines.whose && typeof progress.run?.id === "string") ORDERED_FOR.set(progress.run.id, lines.whose);
  // The local deadline ends the wait, not a run started just before it. Read that same registered page once more.
  const left = !progress.run && progress.until !== undefined ? (progress.until - Date.now()) / 1000 : Infinity;
  // Without the lend this wait could be in vain. One short read instead, and a second look behind it: a program that hands its work on is away for a moment.
  const over = lendOver(progress), cap = left <= 0 || over ? GLANCE_S : left;
  const result = await run(line.argv.slice(1, -1), cap < (io.waitCapS ?? Infinity) ? { ...io, waitCapS: cap } : io);
  const data = result.data as { start_state?: string; start_unconfirmed?: boolean; last_check?: string; started?: boolean; id?: string; settled?: boolean; waiting_for?: string; last_press?: string; opened_at?: string };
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
  // A failed read says nothing about the invitation. A missing reference does.
  const lost = data.start_unconfirmed && (result.exit === "network" || result.exit === "stopped" || data.last_check === "not_reached");
  if (data.started || progress.run || data.settled || data.waiting_for || data.last_press || (data.start_unconfirmed && !lost)) delete progress.ready;
  else if (pending && data.opened_at && progress.ready) progress.ready = withOpening(progress.ready, data.opened_at);
  if (data.settled) progress.over = true;
  book.save(progress);
  if (over && pending && !data.waiting_for && !data.last_press && !result.human && lendOver(progress)) {
    return { ...result, command: "prepare", data: { ...data, say: LEND_OVER, next_step: LEND_OVER }, text: LEND_OVER, exit: undefined, exitMeans: undefined, next: [lines.again()] };
  }
  const waiting = pending || (follow && progress.run === follow.arguments), long = Date.now() - (book.since() ?? 0) > HAND_OVER_MS;
  return { ...result, command: "prepare",
    // The wait goes on and nothing failed. A coding agent shows any other exit of a background task as a failure.
    ...(waiting && result.exit === "network" && { exit: undefined, exitMeans: undefined }),
    ...(pending && !data.waiting_for && !data.last_press && { data: { ...data, next_step: `${data.opened_at ? PAGE_OPENED + " " : ""}Start is still pending. Use next to keep watching. No reply is needed.` } }),
    ...(waiting && !result.human && { next: [long && follow ? follow : lines.watch] }) };
}

const LEND_OVER = "This computer is no longer lent, and Start was not pressed. Repeat the same prepare command without --watch: it asks before this computer is lent again.";
/** The offer that a page without any press was opened for is gone from this computer. A run, or what cannot be read here, is no end of it. */
function lendOver(progress: Progress): boolean {
  const own = progress.ready && progress.code && !progress.plain && !progress.run ? ownCommand() : undefined;
  if (!own) return false;
  const lent = own.lentHere(process.env);
  return !lent || (lent.what === "offer" && !lent.works);
}
const LEND_GONE = "This computer is no longer lent. First check the original workspace for a run. If one started, follow its run ID. Only if none started, repeat the same prepare command without --watch to ask again.";
const OTHER_PAGE = "This computer's offer or run may belong to another page. Keep waiting on the original Start page for the result.";
/** How often a wait looks at this computer's own files for the run that began on it. */
const HERE_MS = 2_000;
/** Another page can start a run on this computer too. A commit speaks only where the person named one. */
function ofAnotherPage(run: { repo: string; revision: string } | undefined, c: Check | undefined): boolean {
  return !run || !c?.model || run.repo.toLowerCase() !== c.model.toLowerCase() || (/^[0-9a-f]{40}$/.test(c.requested_revision ?? "") && run.revision !== c.requested_revision);
}
/** The lending question takes precedence over GPU numbers suggested by the check. */
function gpuSelection(p: Progress): [gpus?: string, kind?: string] {
  return [p.shownGpus ?? p.gpus, p.plain?.kind ?? p.checked?.candidates?.[0]?.gpu_kind ?? p.checked?.gpu ?? undefined];
}
/** An older lender may have recorded no time for the offer. */
function offerTime(lent: { what: string; code?: string; offered_at?: number } | null | undefined, code: string): number | undefined {
  if (lent?.what === "offer" && lent.code === code && Number.isFinite(lent.offered_at)) return lent.offered_at;
}
/** A page that holds no name of the GPU gives no press back, so the computer that was lent for it says when its run begins. Nothing is asked online. */
async function watchHere(progress: Progress, io: Io): Promise<Next["arguments"] | string | null> {
  const own = ownCommand(), until = progress.plain?.until ?? progress.until ?? Infinity, end = Math.min(until, Date.now() + (io.waitCapS ?? JSON_BROWSER_WAIT_S) * 1000);
  const { workspace, code, plain, checked, offered_at } = progress, [gpus, kind] = gpuSelection(progress);
  if (!workspace || !code || !plain) return null;
  if (!own) return LEND_GONE;
  const page = { workspace, count: plain.count, code, gpus, kind, offered_at };
  for (;;) {
    const lent: ReturnType<typeof own.lentHere> = own.lentHere(process.env, Date.now(), page);
    if (!lent) return LEND_GONE;
    if (lent.what === "unread") return null;
    if (offered_at !== lent.offered_at || (offered_at !== undefined && lent.code !== code)) return OTHER_PAGE;
    if (lent.what === "run" && (!lent.run || !lent.model)) return null;
    if (lent.what === "offer" && own.preparedCode(workspace, plain.count, gpus, kind) !== code) return null;
    const other = lent.what === "run" && ofAnotherPage(lent.model, checked);
    if (lent.what === "run" && lent.run && !other) {
      const selection = checked?.requested_revision && checked.model ? selectedRunModel(lent.run, checked.model, checked.requested_revision) : {};
      return { id: lent.run, "workspace-id": workspace, ...selection, wait: true, until: "done" };
    }
    if (Date.now() >= until) return PAGE_GONE;
    if (other) return OTHER_PAGE;
    if (io.signal?.aborted || Date.now() + HERE_MS >= end && end < until) return "Start is still pending. Use next to keep watching. No reply is needed.";
    await realClock.sleep(Math.max(0, Math.min(HERE_MS, end - Date.now())), io.signal);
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

function withOpening(page: Result, opened?: string): Result {
  if (!opened || !page.human) return page;
  const add = (s: string) => s.includes(PAGE_OPENED) ? s : `${PAGE_OPENED} ${s}`;
  const say = add(page.human.say);
  return { ...page, text: add(page.text ?? say), human: { ...page.human, say }, data: { ...page.data as object, opened_at: opened, say } };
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
  const summary = [
    model !== d.body.hf_repo && !human.say.includes(hubNameLine(model)) && hubNameLine(model),
    `Workspace ${typedSlug(w.slug) ?? `ID ${w.id}`}. ${model} on ${device}.`, c.gpu_says, c.wish_says,
    code && !human.say.includes(code) && `Match this computer's code ${code} on Start.`,
    `Fit: ${one ? fitWords(one) : "unknown"}. At most ${usd(most)}. ${ESTIMATE_TEXT}`,
    c.before_yes && (!one || !sureFit(one)) && before,
    c.before_yes ?? [before, ...(c.about_run ?? [])].filter(Boolean).join(" "),
  ].filter(Boolean);
  // Keep the page's complete numbered review, including device risks, the exact
  // commit, any settings that did not fit in the link and what the run includes.
  const text = [...summary, !saysLastStart(human.say) && lastStartWords(last).says, human.say].filter(Boolean).join("\n");
  const say = text.replace(/\r?\n+/g, " ");
  return { command: "prepare", text, data: { state: "ready", workspace: w, ...(c.converted_copy && { converted_copy: c.converted_copy }), at_most_cents: most, ...(last && { last_start: last }),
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
    ...(given === undefined ? [{ name: "model", question: "Which model should become faster? Its name on Hugging Face or the link of its page is enough." }] : []),
    ...(str(p, "gpu") === undefined ? [{ name: "gpu", question: bool(p, "ours") ? "Which GPU type?" : `Which computer has the GPU, this one or another? A computer you rent counts as yours. ${RENT_GPU}` }] : []),
    ...(str(p, "level") === "ultra" && !p.flags.has("target-ms") && !p.flags.has("at-load") ? [{ name: "target", question: ULTRA_TARGET }] : []),
  ];
  if (!list.length) return;
  const first = list[0]!;
  const hint = first.name === "target" ? "Run the same line with --target-ms MS and --at-load N."
    : first.name === "model" ? "Run the same command with the full model name or link after rightnow prepare."
    : bool(p, "ours") ? "Give the GPU type with --gpu. One GPU is the default."
    : "Use --gpu here on the computer with the GPU. For another computer, run the same line there.";
  return { command: "prepare", text: first.question + "\n" + hint, data: { state: "ask", say: first.question, needs: list,
    next_step: "Ask only the first question and wait. Keep their settings. " + hint } };
}

async function agentOrder(p: Parsed, io: Io, run: Run): Promise<Result> {
  const given = p.words[1]?.trim() ?? "", linked = modelOfLink(given, true);
  const made = foldersOpen() && p.flags.has("made-from");
  if (made && !isModelId(str(p, "made-from") ?? "")) throw usage("--made-from takes a public model as ORG/NAME.", "Nothing was sent.");
  const folder = made ? "folder" : (!linked || given === `${linked.model}/`) && modelPath(given, p.flags.has("revision"));
  if (folder && (made || [...p.flags.keys()].every(name => [...SETTINGS, "agreed", "watch"].includes(name)))) {
    if (foldersOpen() && bool(p, "ours")) throw usage("A model in a folder runs on your own GPUs.");
    const unread = folder === "unread", watch = p.flags.has("watch");
    if (!made) throw watch ? folderAdvice(given, false, undefined, unread) : await folderSays(given, io.signal, unread);
    if (watch || !await takesFolders(io.signal)) throw closedOrderFolder();
    throw folderAdvice(given, true, str(p, "made-from"), unread);
  }
  only(p, [...SETTINGS, "agreed", "watch"], name => optionThere("prepare", name, p.flags.get(name)) ?? meantFlag(name, p.flags.get(name)));
  // An interrupted watch must still find the original page, including one without a place.
  const watch = bool(p, "watch"), originalWatch = watch ? checkLine(p, settings(p), { watch: true }, "prepare") : undefined;
  // Names of GPU types are written small everywhere, and typed as on the card.
  const typed = str(p, "gpu");
  if (typed !== undefined) p = copyParsed(p, { flags: new Map(p.flags).set("gpu", typedKind(typed.trim().toLowerCase())) });
  typedSpot(p);
  if (p.words.length > 2 || p.rest.length) throw usage("prepare takes one model.");
  const agreed = str(p, "agreed");
  if (watch && agreed !== undefined) throw usage("--watch only reads. It takes no --agreed.", "Take the line in next as it stands.");
  if (agreed !== undefined && !CODE.test(agreed)) throw usage("--agreed holds what the first call gave.", "Take data.if_yes as it stands.");
  const model = linked?.model ?? (hubName(given) ? given : undefined);
  chosenCopy(str(p, "converted-copy-of"), str(p, "revision"));
  if (model) copyTaken(model, p.flags, () => withoutCopy(p, model));
  const asked = needs(p);
  if (asked && watch) return stopped("no_page",
    "This watch needs the original model and GPU settings. Use the original watch command. If you pressed Start, check the original workspace and follow the exact run ID. Do not press Start again.");
  if (asked) return asked;
  if (!model || !GPU_KIND.test(str(p, "gpu")!)) throw usage("prepare takes a Hugging Face model name and one GPU type, or here for this computer.", "rightnow catalog lists the types. A recorded call goes with rightnow check.");
  if ([...p.flags.values()].some(v => typeof v === "string" && (!/^[a-zA-Z0-9_,.:@-]+$/.test(v) || v.includes("..")))) {
    throw usage("A setting holds a character that no setting of a check has.", "For a recorded call use rightnow check.");
  }
  const there = onGpuComputer(p);
  const oldScope = unplaced(p) ? bodySha([apiBase(), undefined, p.words[1], settings(p).sort()]) : undefined;
  if (oldScope) p.flags.set("own", true);
  const lines: Lines = { there, again: code => checkLine(p, settings(p), { agreed: code }, "prepare"), watch: checkLine(p, settings(p), { watch: true }, "prepare"),
    ...(theirs(p) && { whose: bool(p, "personal") ? "personal" : "own" }) };
  if (oldScope && agreed) return stopped("review_required", "This approval used a different computer. Check again.", { command: "prepare", data: {}, next: [lines.again()] });
  const ms = Math.min(io.waitCapS ?? 98, 98) * 1000, end = Date.now() + ms;
  const result = io.signal?.aborted ? LATE : await within(signal => byDeadline(end, () => onlyRoutes(watch ? WATCH_ROUTES : PREPARE_ROUTES, () => prepareCall(p, io, run, model, watch, end, signal, lines, oldScope)), signal), ms, io.signal);
  if (result !== LATE) return result;
  // A cancelled call is not a timer tick. An agent follows next automatically.
  // Keep the saved preparation, but never hand back a yes or restart a wait.
  if (io.signal?.aborted) return { command: "prepare", exit: "stopped", data: {
    state: "stopped", reason: "interrupted", ...(watch && { outcome: "stopped" }),
    say: watch ? "Stopped waiting. No request to stop the run was sent." : "Preparation interrupted. No request to stop a run was sent.",
    next_step: "Wait for the person to ask to continue. Only then use data.resume.", resume: originalWatch ?? lines.again(),
  } };
  // What was done until here is written down, so the same line goes on from there. Nothing failed.
  return { command: "prepare",
    data: { state: "waiting", say: "Still at work. The same line goes on from here." }, next: [watch ? lines.watch : lines.again(agreed)] };
}

const settings = (p: Parsed) => [...p.flags].filter(([k]) => k !== "agreed" && k !== "json" && k !== "watch");
/** The same preparation of the model itself. */
const withoutCopy = (p: Parsed, model: string): Next => checkLine(copyParsed(p, { words: ["prepare", model] }), settings(p).filter(([name]) => name !== "revision" && name !== "converted-copy-of"), {}, "prepare");
/** A fresh preparation there keeps only what they typed, before the local default and without any approval. */
function onGpuComputer(p: Parsed): Next {
  const link = modelOfLink(p.words[1]!);
  const flags = new Map(settings(p));
  if (link?.revision) flags.set("revision", link.revision);
  const line = checkLine(link ? copyParsed(p, { words: ["prepare", link.model] }) : p, flags, {}, "prepare");
  return awayStep(line);
}
function onAnotherComputer(stop: Result, resume: Next): Result {
  const data = stop.data as { say: string; next_step: string }, line = awayLine(resume);
  const text = data.say.replaceAll(line, "the command below").replace("Run the same line", "Run the command below");
  return { ...stop, data: { ...data, resume, install: LENT_GET,
    next_step: `${data.next_step} Use data.resume only on the computer with those GPUs. If needed, show the person data.install to run there first.` },
    text: [text, "On the computer with those GPUs, install RightNow if needed:", LENT_GET, "Then run there:", line].join("\n") };
}
/** This preparation is over or can't go on as it stands: it is forgotten, and the same line asks anew. */
const ANEW = Symbol("anew");

async function prepareCall(p: Parsed, io: Io, run: Run, model: string, watch: boolean, end: number, signal: AbortSignal, lines: Lines, oldScope?: string): Promise<Result> {
  const dir = store.preparationsDir();
  const inner: PrepareIo = { entry: io.entry, json: true, signal, tty: io.tty,
    out: io.out, err: () => {}, agentOrder: { ...(theirs(p) && personHere(io, process.env) && { foreground: true }) },
    // The one thing a person has to see while a call still runs is where to press Authorize.
    onEvent: e => { if (e.event === "sign_in_waits") event(io, e); },
    get waitCapS() { return Math.max(1, Math.floor((end - Date.now()) / 1000) - 2); },
    get servesKits() { return io.servesKits; },
    get order() { return io.order; }, set order(value) { io.order = value; } };
  // Before the default changed, a named GPU with no place used a scope without a computer.
  // Read its original watch only. An old approval must never enter the new preparation.
  if (oldScope && existsSync(join(dir, oldScope))) {
    const old = journal(dir, oldScope, signal), saved = old.read();
    if (saved && !saved.over) {
      if (watch || ((saved.wait || saved.run) && !saved.ready)) {
        const { whose: _whose, ...previous } = lines;
        return watchPage(old, Object.assign(inner, { onEvent: io.onEvent }), run, { ...previous, watch: checkLine(p, settings(p).filter(([k]) => k !== "own"), { watch: true }, "prepare") });
      }
      return stopped("review_required", "This preparation used a different computer. Check again.", { command: "prepare", data: {}, next: [lines.again()] });
    }
  }
  // A preparation on the person's GPUs is local to that computer.
  const place = theirs(p) ? ownCommand()?.computer() : undefined;
  const scopeOf = (line: Parsed) => bodySha([apiBase(), place, line.words[1], settings(line).sort()]);
  const scope = scopeOf(p);
  let book = journal(dir, scope, signal);
  const kept = book.read();
  // A run that is followed holds no other preparation up, so it is read before the lock.
  if (watch || ((kept?.wait || kept?.run) && !kept.ready && !kept.over)) return watchPage(book, Object.assign(inner, { onEvent: (e: AgentEvent) => event(io, e) }), run, lines);
  // A wish that RightNow does not take is said before anything is looked at or asked.
  if (!kept) await wishesHeld(str(p, "focus"), signal);
  if (theirs(p)) {
    validatePreparation(copyParsed(p, { flags: new Map(settings(asPerson(p))) }));
    // Said before a sign-in and before RightNow hears of the model.
    if (!kept && str(p, "gpu") === "here") await ownCommand()?.askOpens(process.env, signal);
    const root = !kept && str(p, "gpu") === "here" ? await rootFirst(undefined, undefined, signal) : undefined;
    if (root) {
      const says = root.says.join(" "), held = systemHeld(says);
      const stop = stopped(root.reason, held ? says.replaceAll(hereLine(), awayLine(lines.there)) : says, { command: "prepare", data: { resume: lines.again() }, exit: hereExit(root.reason) });
      return held ? onAnotherComputer(stop, lines.there) : stop;
    }
    if (!kept) {
      if (io.json) event(io, { event: "progress", say: LOOKS_HERE });
      else io.err(LOOKS_HERE);
    }
  }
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
        const line = copyParsed(p, { words: ["prepare", model], flags }), nextScope = scopeOf(line);
        const preview = await previewOf(line, inner, run);
        book.forget();
        const next = journal(dir, nextScope, signal);
        const agreed = codeOf(next.number, JSON.stringify([nextScope, previewDigest(preview), workspace?.id, COPY_QUESTION]));
        return { command: "prepare", data: { state: "ask", say: COPY_QUESTION, ask: COPY_QUESTION, converted_copy: copy },
          ifYes: checkLine(line, flags, { agreed }, "prepare") };
      }, async (rows, workspace) => {
        // Each level is a preparation of its own, with its own total and page. The choice agrees to send the word with the
        // settings just shown, and to nothing else. Ultra without a target is no line yet: its two numbers come first.
        const say = `${levelQuestion(rows)} Your choice goes to RightNow with the same settings. That orders nothing.`;
        const lines: Partial<Record<Level, Next>> = {};
        for (const { level } of rows) {
          const flags = new Map(settings(p)).set("level", level);
          if (level === "ultra" && !(flags.has("target-ms") && flags.has("at-load"))) continue;
          const line = copyParsed(p, { words: ["prepare", model], flags }), nextScope = scopeOf(line), preview = await previewOf(line, inner, run);
          const agreed = codeOf(journal(dir, nextScope, signal).number, JSON.stringify([nextScope, previewDigest(preview), workspace?.id, LEVEL_ASK]));
          lines[level] = checkLine(line, flags, { agreed }, "prepare");
        }
        book.forget();
        const { default: usual, ...longer } = lines, asksTarget = rows.some(row => row.level === "ultra") && !longer.ultra;
        return { command: "prepare", data: { state: "ask", say, ask: say, levels: { offered: rows }, if_level: Object.fromEntries(Object.entries(longer).map(([level, step]) => [level, asTask(step)])),
          next_step: `Ask the person and wait. They choose the level, never you. For Default run data.if_yes. ${Object.keys(longer).length ? "For another level run its step in data.if_level. " : ""}${asksTarget
            ? "For Ultra ask for target-ms and at-load first, then prepare again with both, level ultra and every other setting kept." : ""}`.trim() }, ifYes: usual };
      });
      signal.throwIfAborted();
      if (result !== ANEW) {
        if (inner.signed?.expires_note) result.data = { ...result.data as object, ...inner.signed };
        const data = result.data as { state?: string; say?: string };
        // The yes to the copy has ended, so the preparation begins again without it, with its own first question.
        if (copyIsGone(result)) return { ...result, next: [withoutCopy(p, model)] };
        return gone && result.ifYes && data.state === "ask" ? { ...result, data: { ...data, say: `${gone} ${data.say}` } } : result;
      }
      // A run that ended was told of. A page that ended was not, and somebody can have pressed Start in its last minute.
      const previous = book.read();
      gone = previous?.over ? "" : previous?.plain ? OFFER_GONE : PAGE_GONE;
      book.forget();
      // Forgotten once, the same line can only ask. Twice in one call would be a fault of ours.
      if (turn > 0) return stopped("unknown", "This preparation could not go on. Run the same line again.");
    }
  } catch (e) {
    if (e instanceof CliError && (e.exit === "refused" || e.exit === "machine")) {
      const road = programAsks(e.data, e.data?.if_yes as Next | undefined, [e.message, e.hint].filter(Boolean).join("\n"), programRoad()?.STEP);
      if (road) return road;
      const stop = stopped(String(e.data?.reason ?? e.code), [e.message, e.hint].filter(Boolean).join(" "), { command: "prepare", data: { ...e.data, checked: checkedOf(e.data) }, exit: e.exit, human: e.human, next: e.next, ifYes: e.data?.if_yes as Next | undefined });
      // A public list that cannot identify the local GPU still points to the catalog.
      const elsewhere = e.data?.reason === "card_not_yet" && (e.data.resume || p.flags.get("gpu") !== "here");
      return elsewhere ? onAnotherComputer(stop, lines.there) : stop;
    }
    throw e;
  } finally { unlock(); }
}
/** The first call reads this computer before it asks anything. */
const LOOKS_HERE = "RightNow looks at this computer first. Nothing about it is sent.";
const theirs = (p: Parsed): boolean => !bool(p, "ours");
const plainPage = (page: PlainPage) => `${page.otherMemory ? CARD_DIFFERENCE.memory : page.trial ? ownCommand()!.CHIP_WORDS.describe.text : CARD_DIFFERENCE.type}. The page learns of it from this computer${new URL(page.link).searchParams.has("model") ? "" : ", so name the model there yourself"}. Press Start only if At most there is no more than the total above.`;
const PAGE_GONE = "The Start page from before has ended, and no press of Start is known here. If you did press it, say so, and I look at your runs first.";
const OFFER_GONE = "The original GPU offer is gone. First check the original workspace for a run. Only agree to a fresh preparation if no run started.";
/** How long the page's own status is asked for before anything on it is made again. */
const GLANCE_S = 3;

const previewDigest = (d: Preview) => bodySha([d.body_sha256, d.for_start_page, d.ask, d.link_says]);
async function previewOf(p: Parsed, io: Io, run: Run): Promise<Preview> {
  io.signal?.throwIfAborted();
  const line = nextStep(["check"], { name: "model", value: p.words[1]! }, { ...Object.fromEntries(settings(asPerson(p))), "dry-run": true });
  return (await run(line.argv.slice(1, -1), io)).data as Preview;
}

/** A completed login can be followed by a check in the same command. Keep its date out of saved approvals. */
type PrepareIo = Io & { signed?: ReturnType<typeof signInDay> };

async function prepare(p: Parsed, io: PrepareIo, run: Run, model: string, scope: string, book: Book, lines: Lines,
  askCopy: (copy: ConvertedCopy, workspace: Workspace | null) => Promise<Result>, askLevel: (rows: LevelRow[], workspace: Workspace) => Promise<Result>): Promise<Result | typeof ANEW> {
  const pin = pinOf(p), pinned = expectedWorkspace(p), given = str(p, "agreed"), again = lines.again;
  const check = settings(asPerson(p));
  const here = theirs(p);
  const own = here ? ownCommand() : null;
  // A no to the compiler goes on as if nothing had been asked. It is no answer to a question of this command.
  const agreed = given !== undefined && own?.goesWithoutCompiler(process.env, given) ? undefined : given;
  const step = (n: Next) => { io.signal?.throwIfAborted(); return run(n.argv.slice(1, -1), io); };
  let progress = book.read();
  if (progress?.over) return ANEW;
  // Let a local refusal speak first. A missing GPU or a cached workspace must still leave a damaged sign-in visible.
  const firstLook = here && (!progress || (!progress.approval && progress.container !== false));
  const saved = localSignIn();
  const checkSaved = saved.signed_in && !process.env.RIGHTNOW_TOKEN && !process.env.RIGHTNOW_PROFILE && !p.flags.has("profile") &&
    (saved.signed_in === "unread" || store.where() === "file");
  if (checkSaved && !firstLook) await current();
  // The yes to the lend was brought a moment ago, and the program that it started gets ready. Its code comes with its offer.
  const comes = await own?.offerComes(process.env, io.signal, Math.min(60, (io.waitCapS ?? 120) / 2) * 1000);
  if (comes) return lendComes(comes, again(agreed), again);
  let lookedHere = false, container = false, later = false;
  const preflight = async (): Promise<Result | undefined> => {
    lookedHere = true;
    // Doctor asks nobody, and this road has to know. So the word is asked here, before the workspace is looked up.
    const ask = own?.asksOnce(process.env, io.signal);
    await own?.askOpens(process.env, io.signal, undefined, ask);
    const machine = (await run(["doctor"], io)).data as Report & { own_wall?: string };
    if (own && machine.own_run?.open === null) {
      const no = (await own.refusesHere(process.env, machine.gpu, { starts: "system", ask })).filter(r => !r.unheard);
      // What nobody heard is no no. rightnow connect asks once more and says it if RightNow cannot be reached.
      if (no.length) machine.own_run = { open: false, reason: no[0]!.reason, says: no.map(r => r.says).join(" ") };
      else { delete machine.own_run; machine.own_wall ??= own.wallBefore(process.env); }
    }
    const elsewhere = (reason: string, say: string, away: boolean): Result => {
      const stop = stopped(reason, say, { command: "prepare", data: { resume: again() }, exit: hereExit(reason) });
      return away ? onAnotherComputer(stop, lines.there) : stop;
    };
    const warning = machine.checks?.find(c => c.id === "compiler" && c.result === "warn");
    // Doctor leaves out own_wall where something refuses this computer. No trial is needed to tell the person about a container.
    container = !!own && (machine.own_wall === own.IN_CONTAINER || (!!warning && own.wallWarning() === own.IN_CONTAINER));
    const wall = container && own?.IN_CONTAINER;
    const standsHere = gpuStandsHere(machine);
    const noGpu = () => {
      const why = machine.checks?.find(c => c.id === "gpu")?.why ?? unreadAdvice(machine)?.join(" ");
      if (why && (generalGpuAdvice(machine) || standsHere)) return why;
      return ["No GPU was read on this computer.", why && why.replace(/^No GPU was read on this computer\.\s*/, ""),
        "Run the same line on the computer that has it.", RENT_GPU].filter(Boolean).join(" ");
    };
    // Doctor asks nobody. Where RightNow's own word is no to root here, what the person could mend would open nothing.
    const word = own && (machine.own_run || !machine.gpu) ? await own.wordShut(process.env, io.signal) : null, contained = word?.reason === "container_not_open";
    if (word && word.reason !== "word_unread" && (machine.gpu || contained)) return elsewhere(word.reason, word.says.join(" "), contained);
    // A local refusal applies before the workspace lookup, even if doctor grades it as a warning.
    if (machine.own_run) {
      // On a system or a processor that takes no run a GPU would change nothing, and its own line names the right computer.
      const held = systemHeld(machine.own_run.says), nowhere = held || ["system_not_open", "wsl_not_open", "processor_not_open"].includes(machine.own_run.reason);
      const seen = !held && machine.gpu_driver?.state === "no_tool" && machine.gpu && !machine.gpu.mixed && `Read on this computer: ${machine.gpu.count}x ${machine.gpu.name}.`;
      const says = [seen, machine.gpu === null && !nowhere && noGpu(), wall,
        machine.own_run.says.replaceAll(hereLine(), awayLine(lines.there))].filter(Boolean).join(" ");
      return elsewhere(machine.own_run.reason, says, nowhere || machine.own_run.reason === "gpu_not_open" || (machine.gpu === null && p.flags.get("gpu") !== "here") ||
        machine.own_run.reason.startsWith("container_") || (machine.own_run.reason === "kernel_too_old" && container));
    }
    if (checkSaved && firstLook) await current();
    // Another type is no way on here: such a run is on their own GPU.
    if (!machine.gpu) {
      const other = word ? [] : await own?.refusesHere(process.env, null, { missingGpu: true, starts: "system" }) ?? [];
      return elsewhere("no_gpu", [noGpu(), wall, ...other.map(r => r.says)].filter(Boolean).join(" "),
        !standsHere && (p.flags.get("gpu") !== "here" || machine.gpu_driver?.state !== "no_access"));
    }
    if (!own) return stopped("not_open", "This installation cannot lend a GPU. Use the released CLI on the computer with your GPUs.");
    requireVisibleCount(p, machine.gpu.count);
    await own.publicCard(machine.gpu, process.env, io.signal);
    await holdsBoard(copyParsed(p, { words: ["check", model], flags: new Map(check) }), io.signal);
    if (own.lentHere(process.env)?.what !== "offer") {
      const local: Io = { ...io, entry: "shell", json: true, onEvent(e) {
        if (e.event === "connect" && e.says === own.IN_CONTAINER) container = true;
        if (e.event === "connect" && e.says === own.SPACE_LATER) later = true;
        io.onEvent?.(e);
      } };
      // Only the check can resolve a short name. Inspect this computer without asking to fetch that name.
      const look = isModelId(model) ? own.prepareHere(local, model)
        : own.connectHere(parse(["connect"]), local, { ...own.apartHere(), prepare: "look", person: false, one_window: true });
      const result = await look.catch(backToPrepare(again(agreed)));
      if (result.command === "prepare" && (result.data as { resume?: Next }).resume) return result;
      if (!(result.data as { looked?: boolean }).looked) return lendComes(result, again(agreed), again);
    }
  };
  // An answer from an older CLI says nothing of this computer as it is now. It is looked at again before that answer is used.
  if (firstLook) {
    const stop = await preflight();
    if (stop) return stop;
  }
  const d = await previewOf(p, io, run), body = previewDigest(d);
  if (progress && progress.body !== body) {
    if (progress.attempt || progress.wait || progress.ready) return stopped("review_required", "The computer or settings changed after Start was prepared. Check the original page and run.");
    if (here && !lookedHere) {
      const stop = await preflight();
      if (stop) return stop;
    }
    progress = undefined;
  }
  const who = async (): Promise<Workspace> => {
    io.signal?.throwIfAborted();
    const result = await run(["whoami"], io);
    const { workspace } = result.data as { workspace: Workspace };
    if (!checkedWorkspaceId(workspace.id) || !workspace.slug || !SLUG.test(workspace.slug)) throw changedLogin();
    pinHolds(workspace.slug, pin);
    if ((pinned && pinned !== workspace.id) || (saved.id && saved.id !== workspace.id)) throw sameWorkspace();
    return { id: workspace.id, slug: workspace.slug };
  };
  // A saved name can put the question. Only a fresh /me can accept the answer.
  const local = !agreed && !progress?.approval && !progress?.ended && saved.id && saved.signed_in && (!pinned || pinned === saved.id) && (!pin || pinned)
    ? { id: saved.id, slug: saved.signed_in } : null;
  let w: Workspace | null = local;
  try { if (!local) w = await who(); } catch (e) {
    if (!(e instanceof CliError) || !SIGNED_OUT.includes(e.code) || process.env.RIGHTNOW_TOKEN || e.data?.profile_selected) throw e;
    if (pinned || saved.signed_in === "unread" || unreadSignIn(e)) throw e;
  }
  const ended = !w && (!!saved.id || progress?.ended === true);
  const ask = question(d, w && saved.id && saved.signed_in ? { ...w, slug: saved.signed_in } : w, ended, pin ?? pinned ?? null);
  const answer = (workspace: Workspace | null, text: string) => codeOf(book.number, JSON.stringify([scope, body, workspace?.id, text]));
  const asks = async (): Promise<Result> => {
    const code = answer(w, ask), shut = shutSays(await shopToday(io.signal)), of = own && (container ? own.IN_CONTAINER : later && own.SPACE_LATER);
    // The local look is complete. An empty approval permits no service call with the model.
    book.save({ scope, body, approval: "", ended, ...(here && { container: container || later }) });
    return { command: "prepare", data: { state: "ask", ...(shut && { warns: `${shut} ${PAGE_LATER}` }), say: of ? `${of} ${ask}` : ask }, ifYes: again(code) };
  };
  if (progress?.workspace && progress.workspace !== w?.id) {
    if (progress.wait || progress.attempt || progress.ready) throw sameWorkspace();
    book.forget();
    return stopped("other_workspace", "The sign-in changed. Start preparation again in the original workspace.");
  }
  if (!progress?.approval) {
    if (!agreed || (agreed !== answer(w, ask) && !(p.flags.has("converted-copy-of") && agreed === answer(w, COPY_QUESTION)) && !(p.flags.has("level") && agreed === answer(w, LEVEL_ASK)))) {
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
  // A saved question can outlive this computer's setup. Check it again before asking for a new sign-in.
  if (!w && here && !lookedHere && !state.authorizing) {
    const stop = await preflight();
    if (stop) return stop;
  }
  if (!w && !state.looked) {
    // Use the existing public check and its exact disclosure. It must never fall through to a signed request.
    const publicFlags = check.filter(([key]) => key !== "workspace-id");
    io.agentOrder!.publicOnly = true;
    let result: Result | undefined;
    try { result = await step(checkLine(p, publicFlags, { "body-sha256": d.body_sha256 })); }
    catch (e) { if (!(e instanceof CliError) || e.code !== "signed_out" || unreadSignIn(e)) throw e; }
    finally { delete io.agentOrder!.publicOnly; }
    const offered = result && copyOffered(result);
    if (offered) return askCopy(offered, w);
    const road = result && programAsks(result.data, result.ifYes, result.text);
    if (road) {
      book.forget();
      return road;
    }
    const c = result?.data as (Check & { gpu_name_checked?: boolean; fit?: CandidateAnswer["fit"]; room?: CandidateAnswer["room"]; places?: CandidateAnswer["places"] }) | undefined;
    // Whether a recording may go, only the check of somebody who signed in says. So this leads there, and not to another GPU.
    const first = io.agentOrder!.recordFirst;
    if (first) {
      if (!here) {
        book.forget();
        return { command: "prepare", data: { state: "ask", ...forPerson(c), say: `${first} Is there a GPU in this computer, and may I look at it? That look sends nothing.` },
          ifYes: checkLine(p, settings(p).filter(([k]) => k !== "ours"), { own: true }, "prepare") };
      }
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
      const types: Result = { command: "prepare", data: {}, next: [nextStep(["catalog"], null)] };
      if (here || !c?.places?.some(x => x.where === "theirs" && x.open)) return stopped(place.why ?? "not_open", "A run cannot start on the selected GPUs here. rightnow catalog lists the types that can start one.", types);
      return stopped(place.why ?? "not_open", "Your own GPU of this type can start it. May I check the same GPUs on this computer? For another computer, run the line there.",
        { command: "prepare", data: {}, ifYes: checkLine(p, settings(p).filter(([k]) => k !== "ours"), { own: true }, "prepare") });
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
    io.signed = signInDay(a, false);
    state.workspace = w.id;
    save();
  }
  if (state.ready) {
    // Read before repeating the invitation. Check its deadlines and the offer again after the read.
    const seen = await watchPage(book, { ...io, waitCapS: state.plain ? 1 : GLANCE_S }, run, lines, state);
    const told = seen.data as { state?: string; start_state?: string; start_unconfirmed?: boolean };
    const count = state.checked?.candidates?.[0]?.gpu_count ?? state.checked?.count;
    const late = [state.until, state.priceUntil, state.plain?.until].some(t => t !== undefined && Number.isFinite(t) && t <= Date.now());
    const moved = !state.plain && !!state.code && (!count || own?.preparedCode(w.id, count, ...gpuSelection(state)) !== state.code ||
      offerTime(own?.lentHere(process.env), state.code) !== state.offered_at);
    // Only a fresh preparation can ask again after the original offer or page ended.
    if (state.plain && told.start_unconfirmed) return !agreed && own?.lentHere(process.env) === null ? ANEW : seen;
    if (!agreed && late && !seen.human && told.start_state === "ended" && told.state === "ended") return ANEW;
    // watchHere verifies the exact local offer. A press or a lost reference cleared ready in watchPage.
    if (!state.ready || late || seen.human) return seen;
    if (told.start_unconfirmed) return !moved && seen.exit !== "stopped" ? state.ready : seen;
    if (told.start_state !== "pending") return seen;
    if (!moved) return state.ready;
    // The same page stays. This computer is lent again, or its new code is shown. Until then each call looks at the page first.
  }
  const pendingWatch = (reply: Result): Result | undefined => {
    const pending = (reply.data as { start_pending?: { expires_utc: string; waiting_for?: string } } | undefined)?.start_pending;
    if (reply.human || !pending) return;
    const wait = reply.next?.find(n => n.arguments.wait && n.arguments["start-attempt"] && n.arguments["workspace-id"] === state.workspace);
    if (!wait) return;
    // A read that could not clear the invitation for display must not erase the saved one.
    if (!state.ready || pending.waiting_for) {
      state.wait = wait.arguments;
      state.until = Date.parse(pending.expires_utc);
      delete state.ready;
      save();
    }
    return { command: "prepare", data: { state: "waiting", start_state: "pending", start_pending: pending,
      say: pending.waiting_for ? reply.text : "Start is still pending. Use next to keep watching.",
      next_step: (reply.data as Check).next_step }, next: [lines.watch] };
  };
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
    const waiting = pendingWatch(checked);
    if (waiting) return waiting;
    const c = checked.data as Check;
    if (c.this_computer && here) return stopped(c.this_computer.reason, c.this_computer.says, { command: "prepare", data: { resume: againStep() }, exit: hereExit(c.this_computer.reason) });
    if (c.resume && !c.startable && !named.recordFirst && !checked.human) return no({ ...checked, data: { ...c, resume: againStep() } });
    const start = (checked.ifYes ? [checked.ifYes] : checked.next)?.find(n => n.tool === "rightnow_optimize" && n.arguments["start-only"] === true && n.arguments["workspace-id"] === w!.id);
    const opened = checked.human?.action === "start_run" && checked.next?.some(n => n.arguments["start-attempt"]);
    // How long our agent may work changes the total and the page, so the person says it before either, and before a computer is lent.
    if (c.levels && !opened && !p.flags.has("level") && (named.plainPage || (start && c.startable === true && c.at_most_cents !== undefined))) return askLevel(c.levels.offered, w);
    if (opened) {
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
    const code = own.preparedCode(w.id, count, ...gpuSelection(state));
    if (code === null) return stopped("review_required", own.REVIEW_OFFER);
    if (!code) {
      const repo = sameModel(model, c.model) ? c.model : model;
      const resume = state.wait || page ? again() : againStep();
      const lend = await own.prepareHere(io, repo, { workspace: w.id, count, gpus: state.gpus, between: d.for_start_page?.between, revision: d.body.hf_revision, resume, ...(c.level && { longest: (c.card_hours ?? c.level_hours)?.longest }) }).catch(backToPrepare(resume));
      if (lend.command === "prepare" && (lend.data as { resume?: Next }).resume) return lend;
      const q = lend.data as { question?: string; card?: string; says?: string; until_utc?: string; missing?: object };
      const next = lend.ifYes ?? lend.next?.[0];
      if (q.missing || !q.question || next?.argv[1] !== "connect" || !next.arguments.agreed) return lendComes(lend, resume, again);
      if (q.card) {
        state.shownGpus = typeof next.arguments.gpus === "string" ? next.arguments.gpus : undefined;
        save();
      }
      const price = c.at_most_cents !== undefined && c.at_most_cents !== state.amount && `At most ${usd(c.at_most_cents)}. ${ESTIMATE_TEXT}`;
      const opened = (state.ready?.data as { opened_at?: string } | undefined)?.opened_at ?? (page?.data as { start_pending?: { opened_at?: string } } | undefined)?.start_pending?.opened_at;
      const say = [opened && PAGE_OPENED, repo !== model && hubNameLine(repo), q.says, price, ...levelSays(levelOf(c.level), c.card_hours ?? c.level_hours), PYTHON, q.until_utc && `${c.level ? "This" : "The default"} lend ends at ${q.until_utc}.`].filter(Boolean).join(" ").replace(/\r?\n+/g, " ");
      return { command: "prepare", data: { state: q.card ? "lend" : "ask", ...(q.card && { card: q.card }), question: q.question, say, until_utc: q.until_utc,
        resume, next_step: AFTER_LEND }, ifYes: next };
    }
    state.code = io.agentOrder!.machineCode = code;
    state.offered_at = offerTime(own.lentHere(process.env), code);
  }
  if (state.plain) {
    const { link, revision, kit, connect, fixed, card } = state.plain;
    page = { command: "prepare", data: c, human: { action: "start_run", link, wait_command: "", say: startPageSay(link, false, revision, kit, plainPage(state.plain), connect, "", "", false, fixed, state.code, c.last_start) } };
    state.ready = ready(w, d, c, page, lines.watch, state.code, card);
    save();
    return state.ready;
  }
  // A page inherited from Check has no registration step, even when the first check led to a lend.
  if (!page && !state.start) page = await step(checkLine(p, check, { "workspace-id": w.id, "body-sha256": d.body_sha256 }));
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
  if ((state.wait && wait && state.wait["start-attempt"] !== wait.arguments["start-attempt"]) ||
      (!state.start && [page.ifYes, ...(page.next ?? [])].some(n => n?.arguments["start-only"]))) {
    return stopped("review_required", "The Start page changed. Check the original workspace for a run. Do not submit again.");
  }
  const waiting = pendingWatch(page);
  if (waiting) return waiting;
  if (!wait || page.human?.action !== "start_run") {
    // The page has another word for the kit's last start, and nothing was submitted. The next preparation checks anew.
    if (!state.attempt && state.last && !io.agentOrder!.last) book.forget();
    return no(page);
  }
  if (!state.start) state.checked = page.data as Check;
  state.wait = wait.arguments;
  state.until = io.agentOrder!.pageUntil;
  state.priceUntil = io.agentOrder!.priceUntil;
  const status = page.data as { opened_at?: string; start_pending?: { opened_at?: string } };
  state.ready = withOpening(ready(w, d, state.checked ?? c, page, lines.watch, state.code), status.opened_at ?? status.start_pending?.opened_at);
  save();
  return state.ready;
}
