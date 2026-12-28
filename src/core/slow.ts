import { AsyncLocalStorage } from "node:async_hooks";
import type { Parsed } from "./args.ts";
import { liveLine, motionOn, type LiveLine, type LiveTerminal, type Ticker } from "./live.ts";
import { event, type Io } from "./output.ts";
import { marks } from "./style.ts";

/** How long an answer may stay away before a line says so: RightNow's, or the buyer's own engine's. */
export const STILL_ASKING_MS = 3_000;
/** The reads that say nothing by themselves while they wait. `events`: under --json too, for these have progress events. */
const QUIET: Readonly<Record<string, { events: boolean }>> = {
  whoami: { events: false }, logout: { events: false }, runs: { events: false }, catalog: { events: false }, check: { events: true }, logs: { events: true },
};
export const NOT_ANSWERED = "RightNow has not answered yet.";

/** Told that an answer stays away since `from`. What comes back is called once it is there, or RightNow asked for time. */
const asking = new AsyncLocalStorage<((from: number) => () => void) | undefined>();
/** The clock of the asking that runs: held while RightNow's own answer asks for a pause. */
const clock = new AsyncLocalStorage<{ hold(): void; go(): void }>();

/**
 * Run a command. When RightNow takes longer than STILL_ASKING_MS over one answer, one line or one event says so, once.
 * At a person's own terminal that line stays in its place, counts the seconds on and goes when the answer is there.
 * A command that follows a run has a line of its own that moves.
 */
export function saysWhenSlow<T>(name: string, p: Parsed, io: Io, work: () => Promise<T>, screen: { env?: Record<string, string | undefined>; term?: LiveTerminal; ticker?: Ticker } = {}): Promise<T> {
  if (!Object.hasOwn(QUIET, name) || ["follow", "watch", "wait", "until"].some(f => p.flags.has(f))) return work();
  let said = false, ended = false, line: LiveLine | undefined;
  // One command can ask several things at once. The line counts from the one that has waited longest.
  const open = new Set<{ from: number }>();
  const gone = (): void => { line?.stop(); line = undefined; };
  const counts = (from: number): (() => void) => {
    if (ended) return () => undefined;
    const one = { from };
    open.add(one);
    line ??= liveLine(io, screen);
    line.set(() => `${marks().wait} ${NOT_ANSWERED} This ends by itself if none comes.`, () => `${Math.round((performance.now() - Math.min(...[...open].map(o => o.from))) / 1_000)} s`);
    return () => { open.delete(one); if (open.size === 0) gone(); };
  };
  return asking.run(from => {
    if (!io.onEvent && motionOn(io, screen.env, screen.term)) return counts(from);
    if (!said) {
      said = true;
      if (io.onEvent || (io.json && QUIET[name]!.events)) event(io, { event: "still_asking", of: "rightnow" });
      else if (!io.json) io.err(`${marks().wait} ${NOT_ANSWERED} This command ends by itself if none comes.`);
    }
    return () => undefined;
  }, work).finally(() => { ended = true; gone(); });
}

/** One request to RightNow with all its tries, timed for the command around it. */
export function timed<T>(ask: () => Promise<T>): Promise<T> {
  const say = asking.getStore();
  if (!say) return ask();
  let timer: ReturnType<typeof setTimeout> | undefined, there: (() => void) | undefined;
  const hold = (): void => { clearTimeout(timer); there?.(); there = undefined; };
  const go = (): void => { hold(); const from = performance.now(); timer = setTimeout(() => { there = say(from); }, STILL_ASKING_MS); timer.unref?.(); };
  go();
  // Its tries are one asking.
  return asking.run(undefined, () => clock.run({ hold, go }, ask)).finally(hold);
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
