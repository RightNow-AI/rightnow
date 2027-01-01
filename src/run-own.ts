import { utcTime } from "./api/client.ts";
import { onWhen } from "./core/clock.ts";
import { supportPage } from "./core/errors.ts";
import { WORK_DONE } from "./core/live.ts";
import { STOP_COSTS } from "./core/money.ts";
import { diskShort, diskShortSay, type DiskShort } from "./disk.ts";
import { utcWords } from "./one-job.ts";
import { ownLine } from "./own/road.ts";
import { AGENT_ENDS, endOnPage, SAME, type EndWords } from "./run-agent.ts";
import { FAILED_END_REASONS, LIVE_NO_GAIN_WHY } from "./run-live.ts";
import { PLACE_SAYS } from "./run-said.ts";
import { missingLine, OWN_NO_RESULT, OWN_NO_RESULT_SAID, readEndMissing, readMissing, type EndMissing } from "./run-look.ts";

/**
 * A run on the customer's own machine: `runs_on` "theirs" and the member `own_run` of an order, in the names that the
 * console reads. Its machine can be awaited, rest or be away, and then no work goes on, whatever the order's own state says.
 * A run on RightNow's GPUs has none of it.
 */
export const OWN_RUN_STATES = ["waiting", "working", "idle", "checking", "resting", "away", "ended"] as const;
/** Our own side could not begin with the call that the person recorded: before any version of ours, so everything is back. */
export const OWN_CALL_FAULTS = ["call_unread", "call_older_form", "call_unknown", "call_too_large", "call_only_noise", "call_type", "call_beside", "call_not_built"] as const;
/** Why the work on that machine is over. Of these, runner_withdrawn, no_twin and broke_off are ours. stopped and finished are said by the order's own end. */
export const OWN_RUN_ENDS = ["stopped_on_machine", "machine_away", "machine_lost", "restarted", "time_over", "rested_out", "check_too_long", "work_refused", "wrong_model",
  "model_never_came", "machine_paused", "machine_slept", "machine_taken", "machine_busy", "machine_unfit", "line_too_slow", ...OWN_NO_RESULT, "runner_withdrawn", "no_twin", "broke_off", "stopped", "finished", "gain_too_large", "ended_unexplained", "no_longer_started",
  "call_fails", "call_other", "not_repeatable", "call_not_here", "call_late", "call_not_shown", ...OWN_CALL_FAULTS] as const;
export interface OwnRun {
  /** "unknown": a word of a newer RightNow. Nothing is said for it. */
  state: (typeof OWN_RUN_STATES)[number] | "unknown";
  /** When its machine was last heard, and by when it has to come back while it is away. */
  last_heard_utc?: string;
  returns_by_utc?: string;
  /** Paid, but the computer has not taken the run. Only the server can set this deadline. */
  recover_until_utc?: string;
  /** Beside idle or waiting, before the run began: that computer is ready and every place at RightNow is taken. The run begins by itself, and nobody there has anything to do. */
  waits_for_place?: true;
  /** Beside away: that machine let go of the run because the model was not there. The same run goes on if the model comes within its hour. */
  away_why?: "model_never_came";
  /** While it rests: until then, or until somebody there says so. And by when it has to go on. */
  rests_until_utc?: string;
  rest_ends_utc?: string;
  /** The release of our program that its machine has to come with before the run goes on. */
  take_runner?: string;
  /** While it is awaited or rests: when it may work, by its own clock. */
  hours?: { from: string; to: string; weekend: "same" | "all" };
  /** Once it is over: why, where RightNow says it. "unknown": RightNow says why in a word that this version cannot read. */
  end_why?: (typeof OWN_RUN_ENDS)[number] | "unknown";
  /** The first missing file in the order and how many are missing, including it. */
  end_missing?: EndMissing;
  /** During the file check, before any end. */
  missing?: EndMissing;
  /** Beside stopped_on_machine: its bill is not there yet, so the order still reads as running. Nothing runs, and nobody can stop it once more. */
  settling?: true;
  /** Beside machine_unfit: it was the disk of that machine, and nothing else of it. */
  disk?: DiskShort & { word: "small_disk" };
}

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$/, RUNNER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const time = (v: unknown): string | null => (typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const isRow = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** One word, as RightNow writes its closed ones, that is not on the list of this version. */
const laterWord = (v: unknown, known: readonly string[]): boolean => typeof v === "string" && /^[a-z][a-z0-9_]{1,39}$/.test(v) && !known.includes(v);
/** Where a run's end is named beside its machine's own word: each place with the words that this version knows there. */
function laterEnd(b: Record<string, unknown>): boolean {
  const said = [[b.agent_end, AGENT_ENDS], [b.own_end_why, OWN_NO_RESULT], [b.end_reason, END_REASONS], [isRow(b.live) ? b.live.no_gain_why : null, END_REASONS]] as const;
  return said.some(([word, known]) => laterWord(word, known)) && !said.some(([word, known]) => (known as readonly unknown[]).includes(word));
}
const END_REASONS: readonly string[] = [...LIVE_NO_GAIN_WHY, ...FAILED_END_REASONS];
const clock = (v: unknown): v is string => typeof v === "string" && CLOCK.test(v);

/** `orderState`: the order's own. Once that is over so is the work on its machine, whatever the machine last said. `held`: RightNow holds the order back, and then nothing names how it ended. */
export function readOwnRun(b: Record<string, unknown>, orderState: string, held = false): OwnRun | null {
  const row = b.own_run;
  if (b.runs_on !== "theirs" || !isRow(row)) return null;
  const said = OWN_RUN_STATES.find(x => x === row.state) ?? "unknown";
  if (said === "ended" || !["waiting", "measuring", "provisional", "unknown"].includes(orderState)) {
    if (said !== "ended" || held) return { state: "ended" };
    const why = row.end_why == null ? undefined : OWN_RUN_ENDS.find(x => x === row.end_why) ?? "unknown";
    const missing = readEndMissing(why, row.end_missing);
    const small = isRow(row.disk) && row.disk.word === "small_disk" ? diskShort(row.disk) : null;
    // The machine finished its part, and the reason stands beside it, only in words that came after this version.
    const later = (why === undefined || why === "finished" || why === "stopped") && laterEnd(b);
    return { state: "ended", ...(why === "stopped_on_machine" && !later && ["measuring", "provisional"].includes(orderState) && { settling: true as const }), ...(later ? { end_why: "unknown" as const } : why !== undefined && { end_why: why }),
      ...(missing && { end_missing: missing }), ...(!later && why === "machine_unfit" && small && { disk: { word: "small_disk" as const, ...small } }) };
  }
  const times = said === "away" ? ["last_heard_utc", "returns_by_utc"] as const : said === "resting" ? ["rests_until_utc", "rest_ends_utc"] as const : [];
  const hours = said === "waiting" || said === "resting" ? row.hours : null;
  const recover = !held && said === "waiting" && (orderState === "waiting" || orderState === "measuring") && !b.question
    ? utcTime(row.recover_until_utc) : null;
  const missing = !held && !recover && !b.question && (said === "waiting" || said === "checking" || (said === "away" && row.away_why === "model_never_came"))
    ? readMissing(row.missing) : undefined;
  return { state: said, ...(missing && { missing }), ...Object.fromEntries(times.flatMap(key => (time(row[key]) === null ? [] : [[key, row[key]]]))),
    ...(recover?.length === 20 && { recover_until_utc: recover }),
    // Before its very first place the computer has not taken the run yet. A file that is missing there, or an hour to come back in, stands first.
    ...((said === "idle" || said === "waiting") && !held && !missing && !recover && orderState === "waiting" && row.waits_for_place === true && { waits_for_place: true as const }),
    ...(said === "away" && row.away_why === "model_never_came" && { away_why: "model_never_came" as const }),
    ...(said === "resting" && typeof row.take_runner === "string" && RUNNER.test(row.take_runner) && { take_runner: row.take_runner }),
    ...(isRow(hours) && clock(hours.from) && clock(hours.to) && (hours.weekend === "same" || hours.weekend === "all") && { hours: { from: hours.from, to: hours.to, weekend: hours.weekend } }) };
}

const STATE_WORDS: Partial<Record<OwnRun["state"], string>> = { waiting: "waiting for your machine", resting: "resting", away: "machine away" };
/** It waits for RightNow and not for anybody's machine. */
const PLACE_WORD = "waiting for a place";
/** Every word that stands there, for a list that is asked for one of them. */
export const OWN_STATE_WORDS: readonly string[] = [...Object.values(STATE_WORDS), PLACE_WORD];
/** What stands in place of the order's own state while no work goes on, else null. */
export const ownStateWord = (own: OwnRun | undefined): string | null => (own ? own.settling ? "stopped" : own.waits_for_place ? PLACE_WORD : STATE_WORDS[own.state] ?? null : null);
/** What a wait and a watch count as a move of the machine: work and the pauses between two tests are one, and so is every time it was heard. */
export const ownMove = (own: OwnRun | undefined): string | null => (ownStateWord(own) === null && !own?.missing ? null : [own!.waits_for_place ? "place" : own!.state, own!.rests_until_utc, own!.take_runner, ...(own!.away_why ? [own!.away_why] : []),
  ...(own?.missing ? [own.missing.file, own.missing.count] : []),
  ...(own?.recover_until_utc ? [own.recover_until_utc, Date.now() >= Date.parse(own.recover_until_utc)] : [])].join(" "));

/** The hour can pass between the last read and the server ending the order. Never infer a settled payment. */
export function recoverySay(until: string, hour = utcWords, now = Date.now(), command: string | null = ownLine() ?? "the lending command from the run page"): string[] {
  const by = hour(until);
  if (now >= Date.parse(until)) return [`The deadline for your computer to reconnect was ${by}.`,
    "If it missed that deadline, the order ends and your payment goes back to your balance. Check the run page for the result."];
  return [command === null ? `Keep this window open so this computer can reconnect before ${by}.`
    : `Your computer stopped answering. Run ${command} again on that computer before ${by}.`,
    "Otherwise the order ends and your payment goes back to your balance."];
}

/** A coding agent's lending goes on without a window, and the run's data does not say which way it was: so here, and while a run waits, both places that name a missing file stand. */
export function checksFiles(): string {
  const line = ownLine();
  return `The computer checks its files. ${line === null ? "Its own window" : `The window that lends it, or ${line} --status there,`} says if one is missing.`;
}

/**
 * How the run goes on, in the run page's sentences, and the one command that helps now, for the person at that machine, who
 * may sit at another one than the reader. `stopping`: somebody asked for a Stop. A release without that command names the
 * page instead, which shows it. `here`: the reader sits at the very window that lends the machine.
 */
export function ownRunSay(own: OwnRun | undefined, stopping: boolean, here = false, hour = utcWords): string[] {
  const line = ownLine(), open = line !== null;
  const command = (): string => (open ? `On that machine: ${line}` : "The run's page shows the command for that machine.");
  const back = (at: string | undefined): string[] => (at === undefined ? [] : [`If it does not come back by ${utcWords(at)}, the run ends.`]);
  const hours = own?.hours ? [`It works from ${own.hours.from} to ${own.hours.to}${own.hours.weekend === "all" ? " and all weekend" : ""}, by its own clock.`] : [];
  if (own?.settling) return ["It was stopped on your machine, and nothing runs any more.", "Its bill comes in a few minutes. Then the amounts stand here."];
  if (!stopping && own?.state === "waiting" && own.recover_until_utc) return recoverySay(own.recover_until_utc, hour, Date.now(), here ? null : undefined);
  if (own?.waits_for_place) return stopping ? [] : [PLACE_SAYS, here ? "Leave this window open." : "Leave that computer on, and its window open if one lends it.", "Your payment stays held until then."];
  if (own?.state === "waiting") return stopping ? [] : ["Your machine takes the run once the model is on it and its GPU is free.",
    ...(here || !open ? [`Keep ${here ? "this" : "its"} window open: it says what is missing.`] : ["Keep that machine on, and its window open if one lends it.", `That window, or ${line} --status there, says what is missing.`]), ...hours];
  if (own?.state === "away") return stopping
    ? ["Stop was requested. Follow this run until RightNow confirms it has ended.", ...back(own.returns_by_utc)]
    // Its network is well: what helps is the model, and then the same command.
    : own.away_why !== undefined ? ["The model was not ready on your machine, so it let go of the run.", "Get the model there, then run the command there again. The same run goes on.", ...(own.returns_by_utc === undefined ? ["It ends if that takes longer than an hour."] : back(own.returns_by_utc)), command()]
    : [own.last_heard_utc === undefined ? "Your machine does not answer." : `Your machine has not answered since ${utcWords(own.last_heard_utc)}.`,
      `Open its window${open ? ", or run this there" : ""}. The run goes on where it stopped.`, ...back(own.returns_by_utc), command()];
  if (own?.state !== "resting") return [];
  if (stopping) return ["The run is being stopped. Your machine does not have to come back for it."];
  if (own.take_runner !== undefined) return [`The run waits for a newer program on your machine: run the command there again. It takes version ${own.take_runner}.`, ...hours, ...back(own.rest_ends_utc), command()];
  // Until a time it goes on by itself. Else its hours, or somebody there, say when.
  return own.rests_until_utc !== undefined ? [`Your machine rests until ${utcWords(own.rests_until_utc)}. The run goes on then, and resting costs nothing.`, ...hours, ...back(own.rest_ends_utc)]
    : ["Your machine rests, and resting costs nothing. The run goes on once it is on, in its hours, and its GPU is free.", ...hours, ...back(own.rest_ends_utc),
      ...(open ? ["If somebody paused it there, this lets it go on:", `  ${line} --go`] : ["If somebody paused it there, the run's page shows how it goes on."])];
}

/**
 * A finished kit has its last start on the person's own machine, which has to be there until `by`, in the reader's own time
 * or in UTC. What that machine needs now comes with it. Until when it may be away or rest is left out: this hour stands
 * before those, and the last sentence says what happens after it, in the words of the guide of a run there.
 */
export function ownLastSay(own: OwnRun | undefined, by: string, here = false): string[] {
  const line = ownLine(), needs = ownRunSay(own && { ...own, recover_until_utc: undefined, returns_by_utc: undefined, rest_ends_utc: undefined }, false, here);
  const command = line === null ? "The run's page shows the command for that machine." : `On that machine: ${line}`;
  return [here ? WORK_DONE : "The kit is made. Its last start happens on your own computer.", ...needs.filter(x => x !== command), command,
    `It has to run there for that start, until ${by} at the latest.`,
    "The run is paid for what it used, also if that start does not pass or that computer is no longer there for it, unless the fault was ours. Then there is no kit."];
}

/** An end's own sentence and what can come next, null where the sentence says that itself. */
type End = Pick<EndWords, "line" | "next">;
const same = (line: string): End => ({ line, next: SAME });
const CALL_AGAIN = "Record the call again on that machine, or use another kind of GPU. Then start a new run.", OTHER_RUN = "To go further, start a run with another model or other GPUs.";
/** Every word of that list, in the run page's sentences. A null is said by the order's own end. */
const ENDS: Readonly<Record<(typeof OWN_RUN_ENDS)[number], End | null>> = {
  stopped_on_machine: same("The run was ended on your machine by hand."),
  machine_away: same("The run ended: nothing was heard from your machine for an hour."),
  machine_lost: same("The run ended: your machine could not finish its tests."),
  restarted: same("The run ended during a test: your machine was started anew, or its GPU no longer answered."),
  time_over: same("The run ended: the time your machine was lent for left no room for its next test. Lend it for longer next time."),
  rested_out: same("The run ended while your machine rested. Its days of rest were used up, or its sign-in was over."),
  check_too_long: same("The run ended: checking the model's files on your machine took too long."),
  work_refused: same("The run ended: your machine refused a test."),
  wrong_model: { line: "The run ended: the model's files on your machine are not whole, or not the ones of this run.", next: "Get the model's files there again. Then start the run again." },
  model_never_came: { line: "The run ended: the model was not ready on your machine in time.", next: "Get its files there first, and see that its disk has room. Then start the run again." },
  machine_paused: same("The run ended: too many tests were broken off. Your machine was paused or its hours were over. Longer hours help."),
  machine_slept: same("The run ended: too many tests were broken off, because your machine slept. Switch its sleep off while a run works there."),
  machine_taken: same("The run ended: too many tests were broken off, because another program came to its GPU. Lend a GPU that nothing else uses."),
  machine_busy: same("The run ended: another program used your machine's GPU again and again. Lend a GPU that nothing else uses."),
  machine_unfit: { line: "The run ended: the original model did not start on your machine this time. Start the run again. If it ends the same way, try another model or another machine.", next: null },
  line_too_slow: { line: "Your connection was too slow for the test files.", next: "Use a cable or a faster connection for a new run." },
  ...OWN_NO_RESULT_SAID,
  // A press before that program is back is refused.
  runner_withdrawn: { line: "We ended the run: we took back the program that measures on your machine. No later one was ready. The fault is ours.",
    next: "You can start the same run again once our program is back." },
  no_twin: same("We ended the run: no GPU of ours like yours was to be had, and each version starts on one of ours first. The fault is ours."),
  // Nothing was charged. Whether that place takes a new run at once is what the free check says, so nobody is told to start again.
  broke_off: { line: "The run broke off on RightNow's side before it was finished. The fault is ours.", next: "Check again before a new run, it is free." },
  gain_too_large: { line: "The gain measured on your machine is too large to be believed, so there is no kit.", next: OTHER_RUN },
  // No next step: that computer may have to wait before its next Start, so none is promised.
  ended_unexplained: { line: "The run ended without a result, and our records don't show why. It costs what it used.", next: null },
  // Nor here: the model started there before, and nobody knows yet why it no longer did.
  no_longer_started: { line: "The run ended: the model no longer started on your machine.", next: null },
  // The call that the person recorded. Its first five: the same record starts no second run on that kind of GPU, so "again" alone would not be true.
  call_fails: { line: "The run ended: the call you recorded failed when we ran it on your machine.", next: CALL_AGAIN },
  call_other: { line: "The run ended: the call's answer on your machine had another form than in its record.", next: CALL_AGAIN },
  not_repeatable: { line: "The run ended: on your machine, the call you recorded did not give the same answer twice.", next: CALL_AGAIN },
  call_not_here: { line: "The run ended: the call you recorded did not run the same way on your machine.", next: CALL_AGAIN },
  call_late: { line: "The run ended: the call you recorded was not through in the time that we allow for it.", next: "When you start the run again, let nothing else work on that machine." },
  call_not_shown: { line: "We could not check every part of your recorded call, so there is no kit.", next: "Record your call with fewer input sizes, then start a new run." },
  call_unread: { line: "We could not read your recorded call.", next: "Record it once more, then start a new run." },
  call_older_form: { line: "Your call was recorded in an older form that we no longer play. Nothing is wrong with the call itself.", next: "Record it once more, then start the run again." },
  call_unknown: { line: "Your recorded call names an input or a setting that this model does not have.", next: "Record a call of this very model, then start a new run." },
  call_too_large: { line: "Your recorded call is larger than we can play.", next: "Record a smaller call, then start a new run." },
  call_only_noise: { line: "We could only test your call with random inputs.", next: "Record it again as your code really makes it." },
  call_type: { line: "The model fails with an input of the type that your recording names.", next: "Record the call again as your code really makes it, then start a new run." },
  call_beside: { line: "The run ended by a fault of ours, before your call was played.", next: "Start again. Your recording is fine." },
  call_not_built: { line: "We could not run your recorded call.", next: "Start again and allow the model's standard call." },
  stopped: null, finished: null,
};
/** RightNow named a reason that came after this version. Never silence, and never a guess at it. */
const unnamed = (run: string): End => ({ line: endOnPage(run), next: null });

/** Our own doing: a program we took back, a GPU like theirs that we did not get, a run that broke off on our side, and a recorded call that we could not begin with. */
const OURS: readonly OwnRun["end_why"][] = ["runner_withdrawn", "no_twin", "broke_off", ...OWN_CALL_FAULTS];
/** Why a run that its machine ended is over, or null. An order that failed on our side blames no machine: only what was our own doing is a reason then, or a word that this version cannot read. */
export function ownEnd(own: OwnRun | undefined, orderState: string, run: string): End | null {
  if (own?.end_why === undefined || (orderState !== "no_gain" && orderState !== "failed")) return null;
  if (own.end_why === "unknown") return unnamed(run);
  if (orderState === "no_gain" && own.disk) return { line: `The run ended: ${diskShortSay(own.disk).replace(/^T/, "t")}. Give it more next time.`, next: null };
  return orderState === "no_gain" || OURS.includes(own.end_why) ? ownNeverBegan(own) ?? ENDS[own.end_why] : null;
}
/**
 * The model was the reason why nothing began on that machine: it never came, was not the run's, or its look did not end.
 * Its person had the machine there the whole time, so "your machine did not start it" would be untrue. Null: any other end.
 */
export function ownNeverBegan(own: OwnRun | undefined, named = true): End | null {
  if (own?.end_why !== "model_never_came" && own?.end_why !== "wrong_model" && own?.end_why !== "check_too_long") return null;
  const end = ENDS[own.end_why];
  return end && own.end_missing ? { ...end, line: missingLine(own.end_missing, undefined, named) } : end;
}
/**
 * The last word where nothing says why a run on the customer's own machine brought no gain: whoever paid for a part of it
 * can ask. `pressed`: a person stopped it, which is the reason. "stopped" of the machine alone names nobody who stopped it.
 */
export function ownEndUnsaid(own: OwnRun | undefined, run: string, pressed: boolean): End {
  if (pressed) return { line: "This run was stopped.", next: null };
  return { line: `${own?.end_why === "stopped" ? "This run was stopped before its end, and RightNow named no reason." : "RightNow named no reason for this end."} To ask for it, write to us: ${supportPage(run)}`, next: null };
}

/** The sentences about our own rented machines, turned into true ones. Every line of such a run goes through it, so none is forgotten. */
const HERE: readonly (readonly [string, string])[] = [
  ["A machine is starting and loading the model.", "Your machine is loading the model."],
  ["A new machine is starting. The work so far is kept.", "Your machine begins again. The work so far is kept."],
  ["again on the new machine", "again on your machine"],
  ["on a fresh machine", "on your machine"],
  ["on a machine of its own", "on your machine"],
  // Nothing is charged there for GPU work that began, only once a version of ours was made available to it (core/money.ts STOP_COSTS).
  ["Once a Stop charges anything, it charges most of the amount.", STOP_COSTS],
];
export const onOwnMachine = (text: string): string => HERE.reduce((said, [ours, theirs]) => said.replaceAll(ours, theirs), text);

/**
 * Where a finished kit was started last before RightNow gave it out, which the purchase terms promise that a result says. Only
 * one place has a word, and both members come or neither. Absent is not known: it never means a machine of RightNow's.
 */
export interface LastLook { last_look: "own_machine"; last_look_at: string }
export function readLastLook(kit: Record<string, unknown>): LastLook | null {
  const at = typeof kit.last_look_at === "string" ? /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?Z$/.exec(kit.last_look_at)?.[1] : undefined;
  return kit.last_look === "own_machine" && at !== undefined && !Number.isNaN(Date.parse(`${at}Z`)) && new Date(`${at}Z`).toISOString().startsWith(at) ? { last_look: "own_machine", last_look_at: `${at}Z` } : null;
}
/** The three facts of such a kit, in the words that the window at that computer has too (own/look.ts), and when it was. */
export const lastLookSay = (l: LastLook): string =>
  `Measured on your computer. We started the finished kit there once more, in an empty folder, ${onWhen(l.last_look_at)}. We did not start it on a second machine.`;
