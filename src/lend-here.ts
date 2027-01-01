import { parse } from "./core/args.ts";
import { shortTime } from "./core/clock.ts";
import { CliError, runPage } from "./core/errors.ts";
import { atOnce, beside, CTRL_C, liveLine, moves } from "./core/live.ts";
import { STOP_COSTS } from "./core/money.ts";
import { AGAIN_SOON, NOBODY_STOPPED, RunEndUnknown } from "./core/own-takes.ts";
import { emitError, fitHint, LEFT, ownLine, personHint, type Io, type Result } from "./core/output.ts";
import { LENT_AT, LENT_ELSE } from "./core/packages.ts";
import { AGAIN_MS, OFFER_PRESS, OFFER_PRESS_UNUSED, PAID_PRESS, pressCounts } from "./core/press.ts";
import type { Marks } from "./core/style.ts";
import { freeNumbers, readGpus } from "./machine/doctor.ts";
import { sharedGpuFile } from "./own/able.ts";
import { ownPause, standsHere, type ownCommand } from "./own/road.ts";
import { gpuForm, lendsHere } from "./place.ts";

declare const OWN_ROAD_LEFT_OUT: true | undefined;

/**
 * `rightnow optimize MODEL --gpu here` for a person at their own terminal: this computer is lent to the run in the same window
 * that shows the Start page and follows the run. The lending is rightnow connect itself, whole and unchanged: its look, its
 * question, its messages. Here stand only what the two halves of the window know of each other, and the words around them.
 *
 * What holds while it works here: no press and no signal exits this program (Io.holds, main.ts ctrlC), a paid run ends by two
 * presses and then in connect's own way, and what breaks in the half that follows the page is no word about the run. What
 * breaks in this half ends the work here, and the run waits.
 */

/** The page that was made stands for a day. The same line comes back to it where RightNow still names it, and else it makes a new one, which ends the first. */
export const PAGE_STANDS = "The Start page still works. The same line can make a new one, and then this one ends: use the new one.";
export const WINDOW_WORK = "Closing this window stops work here. A lost SSH connection can close it.";

/** Every sentence that this road says besides connect's own. `line`: the command that lends a computer, as this copy is started. */
export const SAYS = {
  // Before Start.
  nothing: "Nothing has started and nothing is paid.",
  first: "You choose whether to lend. Start is in your browser.",
  getting: "Getting ready",
  lent: (until: string): string => `Lent until ${until} by this clock`,
  code: (code: string): string => `On the Start page, check that your machine shows the code ${code}. Review the settings and At most, then press Start there.`,
  there: "On the computer with these GPUs, run this and leave it open. It shows a code:",
  window: "Another window on this computer lends it already. Its code stands there: choose the machine with that code.",
  itself: typeof OWN_ROAD_LEFT_OUT === "undefined" ? "This computer is lent already, and that goes on by itself. rightnow connect --status shows its code: choose the machine with that code." : "", by_itself: "on this computer, and goes on by itself",
  works: (id: string, away = "on this computer, in another window"): string => `Run ${id} works ${away}. A computer takes one run at a time.`,
  unsure: (id: string, says: string): string => `Run ${id} has this computer. ${says}`,
  waits: (id: string, soon = false): string => `Run ${id} waits for this computer. ${soon ? AGAIN_SOON : "This goes on with it:"}`,
  unsaid: (id: string): string => `You asked to stop run ${id}. RightNow did not confirm it. Try again:`,
  another: "Nothing new was lent and nothing was ordered. For a run on another computer, add --no-lend.",
  back: "It works on this computer, and no window lends it now. With your yes it goes on here.",
  page: (lines: readonly string[]): string => ["Nothing was ordered. Add --no-lend to the same line to see the Start page. On the other computer, run:", ...lines, LENT_ELSE].join("\n"),
  pageOver: "The Start page ran out. The same line makes a new page.",
  // From Start on.
  taking: "Start was pressed. Taking the run",
  elsewhere: "This computer has not got that run yet. It can be that another one was chosen on the Start page.",
  /** The page never told this person that their Start went through, so the run is not called theirs. */
  somebody: (id: string): string => `Somebody in your workspace started run ${id} on this computer.`,
  /** The page could not be asked. */
  came: (id: string): string => `Run ${id} was started on this computer. It can be somebody else's in your workspace.`,
  two: (here: string, own: string): string => `Run ${here} works on this computer. Your own run ${own} is at work on another computer, and it is paid too.`,
  other: (its: string, yours: string): string => `This run is for ${its}, not for ${yours}. Someone in your workspace chose this computer for it. Your yes was for one run of the workspace, whichever it is.`,
  started: `Keep this computer on. ${WINDOW_WORK} If it closes, take this step here. ${AGAIN_SOON} RightNow emails you when it ends.`,
  ctrlC: "Press Ctrl-C twice to end the run for good and give this computer back. " + STOP_COSTS,
  /** The run is at RightNow and has not come to this computer. One that was started for this computer ends with its offer. */
  notHere: "Press Ctrl-C twice to take this computer back. If the run was started for this computer, that ends it for good. On another computer it goes on: stop it on its page.",
  /** The same where RightNow takes back an unused computer and no other. */
  notHereUnused: "Press Ctrl-C twice to take this computer back. That does not end the run: stop it on its page.",
  goesOn: "If the run was started on another computer, it goes on there. Stop it on its page.",
  working: "This computer still works on the run",
  clearing: "Giving this computer back",
  ending: "Ending it here and giving this computer back. Leave this window open",
  after: "Ctrl-C only stops following the run now.",
  unseen: "The run goes on here. How it stands at RightNow cannot be shown now:",
  unseenThere: "How the run stands at RightNow cannot be shown now, and it has not come to this computer yet:",
  /** Nobody knows whether it was started for this computer, and taking the offer back would end such a run for good. */
  stillWaits: "This computer still waits for it, so leave this window open. If the run was started on another computer, press Ctrl-C twice here: it goes on there.",
  waiting: "Waiting for the run",
  /** In the half that follows the page. */
  brokePage: "Something broke in the part of this window that follows the page.",
  /** In the half that lends. */
  broke: "Something broke in the part of this window that lends this computer. So what works here ends now.",
  stands: "Your run still stands, and nothing works on it now. Run the same line again within the hour, and it goes on.",
  standsSoon: `Your run still stands, and nothing works on it now. ${AGAIN_SOON}`,
  standsUntil: (time: string): string => `Your run still stands, and nothing works on it now. Run the same line again before ${time}, and it goes on.`,
  runOver: "Its page says what the run came to, and what became of the money.",
  left: (paths: readonly string[]): string => `Something of the run is still on this computer, and it could not be taken away: ${paths.join(", ")}.`,
} as const;


export { CTRL_C };
export interface Taken { id: string; model: { repo: string; revision: string } | { theirs: string; repo?: never } }
/** `given`: the person said yes to all of it, so from here on a stop is a word on the run that stands here. `unused`: RightNow takes this computer back only while no order holds it. */
export type Heard = { code: string; until: number; unused?: true } | { order: Taken } | { given: boolean };
/** The page is done waiting. The person's stop remains available if a run arrives. */
type LendIo = Io & { depart?: AbortSignal };
/** What the lending needs of the check: the hours that were typed, and how many GPUs the run takes. */
export interface LendAsk { between?: string; count?: number; longest?: number; /** The person chose a longer level for it. */ long?: true; workspace_id: string; /** The run's model, so that the yes names it for the download of its files. */ model?: string; revision?: string; /** The folder of the person's own model, made from that one. Nothing is downloaded then. */ folder?: string; /** It goes on with the run that waits here, and with no other. */ resumes?: true }
/** The road to a run on this computer, where this release has it. A test plays it. */
export interface Lend {
  /** What stands here already, by the files of an earlier start alone. `works`: a window lends this computer now. `away`: where that window is, if this program cannot see it. `stopped`: its person stopped it, and RightNow did not confirm that yet. */
  stands(): Promise<{ what: "run" | "offer" | "unread"; run: string | null; works: boolean; /** No window holds it: it goes on by itself (own/keeper.ts). */ itself?: true; away?: string; /** Nobody can know yet whether that one still works: the words for it. */ unsure?: string; stopped?: true; /** That run has not begun here. */ waits?: true } | null>;
  start(ask: LendAsk, io: LendIo, heard: (what: Heard) => void): Promise<Result>;
  /** What of a run is still on this computer, by a look alone. */
  left?(): readonly string[];
}

/** For a printed line only. Name free GPUs or show the form for choosing that many. */
export async function gpusToLend(count: number, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (sharedGpuFile()) return null;
  const { gpu, gpus } = await readGpus();
  if (!gpu) return gpuForm(count);
  if (count >= gpu.count) return null;
  const free = gpus ? freeNumbers(gpus) : [], some = lendsHere(count, gpu, gpus, env);
  return some && some.split(",").every(n => free.includes(Number(n))) ? some : gpuForm(count);
}

type Own = NonNullable<ReturnType<typeof ownCommand>>;
/** The real one: rightnow connect in this process. */
export const ownLend = (own: Own, env: Record<string, string | undefined> = process.env): Lend => ({
  async stands() {
    const here = await standsHere(env), seen = own.seenHere(env), { itself, away, unsure, stopped, waits } = seen ?? {}, works = seen ? seen.works : own.worksHere(own.ownRoot(env));
    // An offer that nobody holds any more is none.
    return here && (works || here.what !== "offer") ? { what: here.what, run: here.run, works, ...(itself && { itself }), ...(away && { away }), ...(unsure && { unsure }), ...(stopped && { stopped }), ...(waits && { waits }) } : null;
  },
  async start({ between, count, longest, long, workspace_id, model, revision, folder, resumes }, io, heard) {
    const typed = ["connect", ...(between === undefined ? [] : ["--between", between]),
      ...(folder ? ["--model", folder, ...(model ? ["--made-from", model] : [])] : [...(model === undefined ? [] : ["--fetch-model", model]), ...(revision ? ["--revision", revision] : [])])];
    return await own.connectHere(parse(typed, new Set(own.connectCommand.booleans)), io, { heard, workspace_id, one_window: true, checked_count: count, ...(io.depart && { depart: io.depart }), ...(resumes && { resumes }), ...(longest !== undefined && { longest }), ...(long && { long }) });
  },
  left: () => own.leftHere(env, own.ownRoot(env)).map(l => l.why === "runs" ? `process ${l.pid} of ${l.path}` : l.path),
});

export type Ended = { result: Result } | { error: unknown };
export interface Lending {
  /** What was heard so far. `until`: when this computer is the person's again, in milliseconds. */
  code(): string | null;
  /** Each code that comes from here on, once. */
  codes(then: (code: string) => void): void;
  until(): number;
  order(): Taken | null;
  ended(): Ended | null;
  /** Something threw where nobody caught it, so the work here was ended. */
  broke(): boolean;
  /** The page says that Start went through. This computer may not have heard of it yet. */
  paid(): void;
  /** The run is over: nothing paid hangs on a press any more, until another one comes. */
  free(): void;
  /** Start went through and the run has not come to this computer. It can still be on its way here, and then it ends with the offer. */
  owed(): boolean;
  /** RightNow takes this computer back only while no order holds it, so a press ends no run that has not come here. */
  unused(): boolean;
  /** The code is known, or a run took this computer, or it is over. */
  shown: Promise<void>;
  /** A run took this computer, or it is over. */
  moved: Promise<void>;
  over: Promise<void>;
  /** The person's own word, as Ctrl-C at any other moment. */
  stop(): void;
  /** They said it, or this program was asked to end. */
  stopping(): boolean;
  /** No run came to this computer and this window waits for none any more. */
  takeBack(): void;
}

/**
 * The lending as it goes on beside the rest of the window. None of its promises rejects, and it ends by its own end, by the
 * person's press or by a word from outside, never by a fault of the other half. `say`: a line of connect's, for the screen.
 * `waits`: a paid run stands on this computer already, and this goes on with it.
 */
export function lending(begin: (io: LendIo, heard: (what: Heard) => void) => Promise<Result>, io: Io, say: (line: string) => void, waits = false): Lending {
  let pressed = false, given = false, paid = false, free = false, unused = false;
  let tells: ((code: string) => void) | null = null;
  const stop = new AbortController(), depart = new AbortController(), shown = Promise.withResolvers<void>(), moved = Promise.withResolvers<void>();
  const now: { code: string | null; until: number; order: Taken | null; ended: Ended | null; broke: boolean } = { code: null, until: 0, order: null, ended: null, broke: false };
  const stopping = (): boolean => pressed || io.signal?.aborted === true;
  // What the half that follows the page can break at is caught there. So an error that nobody caught is one of this half, also where
  // nobody can name its place: the test version ends in connect's own way, as at a terminal that closed, and the run waits.
  const net = (): void => {
    if (now.broke) return;
    now.broke = true;
    stop.abort(LEFT);
    try { beside(() => say(SAYS.broke)); } catch { /* it ends all the same */ }
  };
  // Start can have gone through before either half of the window hears of it.
  const known = () => now.order !== null || paid || (waits && given);
  /** Whether a second press ends a paid run. */
  const ends = () => known() && (!unused || now.order !== null || waits);
  let reset: ReturnType<typeof setTimeout> | undefined;
  const presses = () => pressCounts({ paid: () => !free && !now.broke && !stopping() && (known() || given || now.code !== null), says: () => {
    const lines = ends() ? [moves() ? PAID_PRESS.moves : PAID_PRESS.still, ...ownPause()] : [unused ? OFFER_PRESS_UNUSED : OFFER_PRESS];
    // Drawn with the line that stays. Whatever this window comes to meanwhile has words of its own, and those stand.
    clearTimeout(reset);
    const again = unused && !ends() ? CTRL_C.unused : CTRL_C.again;
    io.holds = again;
    reset = setTimeout(() => { if (io.holds === again) io.holds = ends() ? CTRL_C.run : CTRL_C.offered; }, AGAIN_MS);
    reset.unref();
    atOnce(() => { for (const line of lines) say(told(line)); });
  } });
  // The questions of the lending count with the same rule, and they hold this from the start.
  let counts = presses();
  const newPresses = () => { clearTimeout(reset); counts = presses(); };
  io.counts = Object.assign(() => counts(), { reset() {
    newPresses();
    if (io.holds === CTRL_C.again || io.holds === CTRL_C.unused) io.holds = ends() ? CTRL_C.run : CTRL_C.offered;
  } });
  const heard = (what: Heard): void => {
    if ("given" in what) {
      given = what.given;
      // The offer was not taken, so its code names no computer any more.
      if (!given) { now.code = null; newPresses(); }
      io.holds = !given ? CTRL_C.ready : waits ? CTRL_C.run : CTRL_C.offered;
      return;
    }
    if ("order" in what) {
      // Another run than the one that is over: a press ends that one, so it takes two again.
      if (now.order?.id !== what.order.id) {
        free = false;
        if (unused || now.order !== null) newPresses();
        io.holds = CTRL_C.run;
      }
      now.order = what.order;
      moved.resolve();
      if (depart.signal.aborted) beside(() => say(told(`Start was pressed for run ${what.order.id}. See ${runPage(what.order.id)}`)));
    } else {
      if (now.order !== null) return;
      const fresh = now.code !== what.code, changed = unused !== (what.unused === true);
      // Repeated status for the same offer keeps its prompt. A replacement
      // must never inherit a press meant for the previous computer code.
      if ((fresh && now.code !== null) || changed) newPresses();
      now.code = what.code;
      now.until = what.until;
      unused = what.unused === true;
      // It is offered anew, so nothing of an earlier run stands here any more.
      waits = false;
      if (fresh || changed || (io.holds !== CTRL_C.unused && io.holds !== CTRL_C.again)) io.holds = ends() ? CTRL_C.run : CTRL_C.offered;
      if (fresh) tells?.(what.code);
    }
    shown.resolve();
  };
  // Set before anything starts: from here on a press ends the work and never this program under it.
  io.holds = waits ? CTRL_C.waits : CTRL_C.ready;
  process.on("uncaughtException", net);
  process.on("unhandledRejection", net);
  const goes = async (): Promise<Result> => await begin({ ...io, depart: depart.signal, err: line => beside(() => say(line)), signal: AbortSignal.any([stop.signal, ...(io.signal ? [io.signal] : [])]) }, heard);
  const over = goes().then((result): Ended => ({ result }), (error: unknown): Ended => ({ error })).then(ended => {
    now.ended = ended;
    clearTimeout(reset);
    io.holds = undefined;
    io.counts = undefined;
    process.off("uncaughtException", net);
    process.off("unhandledRejection", net);
    shown.resolve();
    moved.resolve();
  });
  return { code: () => now.code, codes: then => { tells = then; }, until: () => now.until, order: () => now.order, ended: () => now.ended, broke: () => now.broke, shown: shown.promise, moved: moved.promise, over, stop: () => { pressed = true; stop.abort(); }, stopping, takeBack: () => depart.abort(NOBODY_STOPPED),
    unused: () => unused, paid: () => { paid = true; if (now.ended === null && ends()) io.holds = CTRL_C.run; }, free: () => { free = true; }, owed: () => paid && !free && now.order === null };
}

/** The end of a lending in its own words. */
export function endedSays(ended: Ended): string {
  if ("result" in ended) return ended.result.text ?? "";
  const e = ended.error;
  return e instanceof CliError ? `${e.message}\n${personHint(e, "connect")}`.trimEnd() : "The lending of this computer broke off.";
}

/** The window that both halves share, as the command in it has it (person-order.ts). */
export interface Shared { io: Io; env: Record<string, string | undefined>; m: Marks; now(): number; say(line: string): void; quiet(line: string): void; run(argv: readonly string[], io: Io): Promise<Result> }
/** A sentence of the table for this window, two spaces in and no wider than the usual terminal. */
export const told = (text: string): string => text.split("\n").flatMap(line => line.startsWith(`${LENT_AT} `) ? [line] : fitHint(line, 76).split("\n")).map(line => `  ${line}`).join("\n");
/** The same behind a mark. */
export const marked = (mark: string, text: string): string => `${mark}${told(text).slice(1)}`;
const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** The line that moves while this computer's half has the word. What Ctrl-C does stands at its end, until somebody pressed it. `over`: the run itself is over, and a press ends nothing of it. */
export async function moving({ io, env, now }: Shared, lent: Lending, what: string, until: Promise<unknown>, over = false): Promise<void> {
  const line = liveLine(io, { env }), from = now();
  line.set(frame => `${frame} ${lent.stopping() ? SAYS.ending : what}   ${clock(now() - from)}`, () => lent.stopping() || over ? "" : io.holds ?? "");
  try { await until; } finally { line.stop(); }
}

/** An error of connect's, whole and in its own words, and behind it how it goes on from here. The exit is the error's own. */
function brokeOff({ io }: Shared, e: unknown, data: object, then: string): Result {
  if (!(e instanceof CliError) || e instanceof RunEndUnknown) throw e;
  emitError(io, "connect", e);
  return { command: "optimize", data, text: then, exit: e.exit };
}

/** How long RightNow waits for a computer that says nothing is an hour from its last word. That one came a little before the end here. */
const WAITS_MS = 55 * 60_000;
/**
 * A fault in the lending half ended the work here. This computer is looked at once more, and what could not be taken away is
 * named. Nothing starts again by itself, and what the run costs is not said: that is RightNow's to decide by its own records.
 */
async function brokenHere(w: Shared, lend: Lend, data: object, else_: string): Promise<Result> {
  const here = await lend.stands().catch(() => null), stands = here?.what === "run", left = (() => { try { return lend.left?.() ?? []; } catch { return []; } })();
  return { command: "optimize", data, exit: "machine", text: [marked(w.m.going, stands ? here.waits ? SAYS.standsSoon : SAYS.standsUntil(shortTime(w.now() + WAITS_MS, w.now())) : else_), ...(left.length > 0 ? [told(SAYS.left(left))] : [])].join("\n") };
}

/** This computer is not lent any more and no run came to it: connect's own words, and what still stands. */
export async function notLent(w: Shared, lent: Lending, lend: Lend, still: string | (() => Promise<string>)): Promise<Result> {
  await moving(w, lent, SAYS.clearing, lent.over);
  const end = lent.ended()!;
  const stays = typeof still === "string" ? still : await still();
  if (lent.broke() && !lent.stopping()) return await brokenHere(w, lend, { started: false }, stays);
  if ("error" in end && !lent.stopping()) return brokeOff(w, end.error, { started: false }, told(stays));
  // Start was pressed in the moment of that press, and the run waits for this computer (own/command.ts stillWaits). No sentence on a Start that did not come belongs behind it.
  const waits = "result" in end ? end.result.data as { state?: string; run_id?: string } : null;
  if (waits?.state === "goes_on" && waits.run_id !== undefined) return { command: "optimize", data: { run_id: waits.run_id }, text: marked(w.m.going, endedSays(end)), exit: "stopped" };
  return { command: "optimize", data: { started: false }, text: `${marked(w.m.going, endedSays(end))}\n${told(stays)}`, exit: ("result" in end ? end.result.exit : undefined) ?? "stopped" };
}

/**
 * From Start on: the run is followed on RightNow and works on this computer, in one window, until both are over. Neither half
 * ends the other by a fault of its own. A watch that broke leaves the run at work. A lending that broke ends the watch, since
 * only the person can bring this computer back. The result is the run's own, and after a press it is connect's word on it.
 */
export async function together(w: Shared, lent: Lending, lend: Lend, id: string, model: string): Promise<Result> {
  const { io, m } = w, its = lent.order()?.model.repo, say = (line: string) => beside(() => w.say(line));
  if (its === undefined && !lent.ended()) say(told(SAYS.elsewhere));
  if (its !== undefined && its !== model) say(told(SAYS.other(its, model)));
  // Only a run that this computer has heard of is known to work here.
  const holds = (texts: readonly string[]): void => beside(() => { for (const text of texts) w.quiet(told(text)); io.err(""); });
  let departing = false;
  if (lent.order()) holds([SAYS.started, SAYS.ctrlC]);
  else if (!lent.ended()) {
    holds([lent.unused() ? SAYS.notHereUnused : SAYS.notHere]);
    void lent.moved.then(() => {
      if (departing) return;
      const here = lent.order();
      if (here && here.id !== id) say(told(SAYS.two(here.id, id)));
      if (here && !lent.ended()) holds([SAYS.started, SAYS.ctrlC]);
    }).catch(() => undefined);
  }
  const away = new AbortController(), seen: { result?: Result; error?: unknown; over: boolean } = { over: false };
  const follower: Io = { ...io, err: line => beside(() => io.err(line)), signal: AbortSignal.any([away.signal, ...(io.signal ? [io.signal] : [])]), get holds() { return io.holds; } };
  const watch = (async () => await w.run(["run", id, "--watch"], follower))().then(result => { seen.result = result; }, (error: unknown) => { seen.error = error; }).then(() => { seen.over = true; });
  await Promise.race([watch, lent.over]);
  if (!lent.ended()) {
    const r = seen.result, here = lent.order(), settled = (here === null || here.id === id) && (r?.data as { settled?: boolean } | undefined)?.settled === true;
    // Nobody follows the run in this window any more. One that is over and never came to this computer needs nothing here.
    // Any other can still be on its way here, whatever became of the watch, and it would end with the offer: so that stays.
    const none = here === null;
    if (r === undefined && !lent.stopping()) say(`${marked(m.going, none ? SAYS.unseenThere : SAYS.unseen)}\n${told(seen.error instanceof CliError ? seen.error.message : SAYS.brokePage)}`);
    if (settled && none) {
      departing = true;
      lent.takeBack();
      await moving(w, lent, SAYS.waiting, lent.moved);
      const late = lent.order();
      if (late && late.id !== id) return await together(w, lent, lend, late.id, model);
    }
    if (settled) lent.free();
    if (!settled && none && !lent.stopping()) {
      say(told(SAYS.stillWaits));
      await moving(w, lent, SAYS.waiting, lent.moved);
    }
    if (!lent.ended()) await moving(w, lent, settled ? SAYS.clearing : SAYS.working, lent.over, settled);
  }
  const end = lent.ended()!, local = lent.order()?.id ?? id;
  if (lent.broke() && !lent.stopping()) {
    away.abort();
    await watch;
    const r = await brokenHere(w, lend, { run_id: local }, SAYS.runOver);
    return { ...r, text: [r.text, "", "  See the run:", "", `  ${ownLine("run", local)}`].join("\n") };
  }
  if (lent.stopping() || "error" in end) {
    away.abort();
    await watch;
    // Another computer goes on with it. So what stands in the folder that both have is not this one's to speak of.
    const gone = "error" in end && end.error instanceof CliError && end.error.data?.reason === "taken_over";
    const left = gone ? null : await lend.stands().catch(() => null), still = left?.what === "run" ? told(left.waits ? SAYS.standsSoon : SAYS.stands) : null;
    if ("error" in end && !lent.stopping()) {
      if (gone) return brokeOff(w, end.error, { run_id: local }, ["", "  See the run:", "", `  ${ownLine("run", local)}`].join("\n"));
      if (still === null) throw end.error;
      return brokeOff(w, end.error, { run_id: local }, still);
    }
    // Connect has just said that this very run waits for this computer (notLent). Then it is on no other one.
    const word = "result" in end ? end.result.data as { state?: string; run_id?: string } | null : null, waits = word?.state === "goes_on" && word.run_id === id;
    return { command: "optimize", data: { run_id: local }, exit: "stopped", text: [marked(m.going, endedSays(end)), ...(still === null ? [] : [still]), ...(lent.order() === null && !waits ? [told(SAYS.goesOn)] : []), "", "  See the run:", "", `  ${ownLine("run", local)}`].join("\n") };
  }
  if ("result" in end) say(marked(end.result.exit ? m.going : m.done, endedSays(end)));
  // This computer is theirs again, and the run can still go on at RightNow.
  if (!seen.over) beside(() => w.quiet(told(SAYS.after)));
  await watch;
  return seen.result ?? await w.run(["run", id], io);
}
