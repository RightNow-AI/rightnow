import { AsyncLocalStorage } from "node:async_hooks";
import type { Parsed } from "./args.ts";
import { BUSY, liveLine, motionOn, type LiveLine, type LiveTerminal, type Ticker } from "./live.ts";
import { event, type Io } from "./output.ts";
import { marks } from "./style.ts";

/** How long an answer may stay away before a line says so: RightNow's, or the buyer's own engine's. */
export const STILL_ASKING_MS = 3_000;
/** At a person's own terminal a line stands this soon: nothing at all after Enter reads as a command that hangs. */
export const FIRST_SIGN_MS = 400;
const READ_SIGN_MS = 1_500;
/** The reads that say nothing by themselves while they wait. `events`: under --json too, for these have progress events. */
const QUIET: Readonly<Record<string, { events: boolean }>> = {
  whoami: { events: false }, logout: { events: false }, runs: { events: true }, catalog: { events: false }, check: { events: true }, logs: { events: true },
};
/** One look at a run is as silent. It gets the line of a person's terminal and nothing else, and only where no other flag asks more of it than the look. */
const LOOKS = (name: string, p: Parsed): boolean => name === "run" && [...p.flags.keys()].every(f => f === "workspace-id" || f === "status-only");
export const NOT_ANSWERED = "RightNow has not answered yet.";
/** What a person reads until then. */
export const ASKS = "Asking RightNow";

/** One asking: when it is spoken of, what is said then, that RightNow itself asked for time, and that it is over. */
interface Asking { after: number; says(): void; rests?(): void; over(): void }
const asking = new AsyncLocalStorage<((from: number) => Asking) | undefined>();
/** The clock of the asking that runs: held while RightNow's own answer asks for a pause. */
const clock = new AsyncLocalStorage<{ hold(): void; go(): void }>();

/** Between two askings of one command, the time that belongs to the same wait. */
const IN_A_ROW_MS = 250;

/** The line of a person's terminal. It stands from FIRST_SIGN_MS on, says from STILL_ASKING_MS on that no answer came, counts those seconds, and goes with the answer. */
function personsLine(io: Io, screen: Screen): { begin(from: number): Asking; end(): void } {
  // One command can ask several things at once. The line counts from the one that has waited longest.
  const open = new Set<{ from: number; rests: boolean }>();
  let line: LiveLine | undefined, ended = false, first = 0, last = -Infinity;
  const waited = (): number => { const all = [...open].filter(o => !o.rests); return all.length === 0 ? 0 : performance.now() - Math.min(...all.map(o => o.from)); };
  const late = (): boolean => waited() >= STILL_ASKING_MS;
  const draws = (): void => {
    if (ended) return;
    (line ??= liveLine(io, screen)).set(frame => late() ? `${marks(screen.env).wait} ${NOT_ANSWERED} This ends by itself if none comes.` : `${frame} ${[...open].every(o => o.rests) ? BUSY : ASKS}`,
      () => late() ? `${Math.floor(waited() / 1_000)} s` : "");
  };
  return {
    begin(from) {
      // Several askings in a row are one wait for whoever sits there. The sign of life counts from the first of them.
      if (open.size === 0 && from - last > IN_A_ROW_MS) first = from;
      const one = { from, rests: false };
      open.add(one);
      return {
        after: Math.max(0, first + FIRST_SIGN_MS - from), says: draws,
        rests() { one.rests = true; draws(); },
        over() { if (!open.delete(one)) return; last = performance.now(); if (open.size === 0) line?.set(null); },
      };
    },
    end() { ended = true; line?.stop(); },
  };
}
interface Screen { env?: Record<string, string | undefined>; term?: LiveTerminal; ticker?: Ticker }

/**
 * Run a command. When an answer takes too long, one line or one event says so, once.
 * At a person's own terminal a line that moves stands there long before that (personsLine).
 * A command that follows a run has a line of its own that moves.
 */
export function saysWhenSlow<T>(name: string, p: Parsed, io: Io, work: () => Promise<T>, screen: Screen = {}): Promise<T> {
  const person = !io.onEvent && motionOn(io, screen.env, screen.term), quiet = Object.hasOwn(QUIET, name);
  if (!quiet && !(person && LOOKS(name, p)) || ["follow", "watch", "wait", "until"].some(f => p.flags.has(f))) return work();
  if (person) {
    const line = personsLine(io, screen);
    return asking.run(line.begin, work).finally(line.end);
  }
  let said = false;
  const says = (): void => {
    if (said) return;
    said = true;
    if (io.onEvent || (io.json && QUIET[name]!.events)) event(io, { event: "still_asking", of: "rightnow" });
    else if (!io.json) io.err(`${marks().wait} ${NOT_ANSWERED} This command ends by itself if none comes.`);
  };
  return asking.run(() => ({ after: name === "runs" ? READ_SIGN_MS : STILL_ASKING_MS, says, over() {} }), work);
}

/** One request to RightNow with all its tries, timed for the command around it. */
export function timed<T>(ask: () => Promise<T>): Promise<T> {
  const begin = asking.getStore();
  if (!begin) return ask();
  let timer: ReturnType<typeof setTimeout> | undefined, one: Asking | undefined;
  const over = (): void => { clearTimeout(timer); one?.over(); one = undefined; };
  const go = (): void => {
    over();
    one = begin(performance.now());
    if (one.after === 0) return one.says();
    timer = setTimeout(one.says, one.after);
    timer.unref?.();
  };
  const hold = (): void => { clearTimeout(timer); one?.rests?.(); };
  go();
  // Its tries are one asking.
  return asking.run(undefined, () => clock.run({ hold, go }, ask)).finally(over);
}

/**
 * The pause after an answer that did come: RightNow asked for time (a 429 or a 503), so nobody is told in it that it has
 * not answered. The time over the next try begins once the pause is over.
 */
export async function answeredPause(pause: Promise<void>): Promise<void> {
  const time = clock.getStore();
  time?.hold();
  await pause;
  time?.go();
}
