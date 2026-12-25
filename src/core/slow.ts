import { AsyncLocalStorage } from "node:async_hooks";
import type { Parsed } from "./args.ts";
import { event, type Io } from "./output.ts";
import { marks } from "./style.ts";

/** How long an answer may stay away before a line says so: RightNow's, or the buyer's own engine's. */
export const STILL_ASKING_MS = 3_000;
/** The reads that say nothing by themselves while they wait. `events`: under --json too, for these have progress events. */
const QUIET: Readonly<Record<string, { events: boolean }>> = {
  whoami: { events: false }, runs: { events: false }, catalog: { events: false }, check: { events: true }, logs: { events: true },
};
export const NOT_ANSWERED = "RightNow has not answered yet.";

const asking = new AsyncLocalStorage<(() => void) | undefined>();
/** The clock of the asking that runs: held while RightNow's own answer asks for a pause. */
const clock = new AsyncLocalStorage<{ hold(): void; go(): void }>();

/**
 * Run a command. When RightNow takes longer than STILL_ASKING_MS over one answer, one line or one event says so, once.
 * A command that follows a run has a line of its own that moves.
 */
export function saysWhenSlow<T>(name: string, p: Parsed, io: Io, work: () => Promise<T>): Promise<T> {
  if (!Object.hasOwn(QUIET, name) || ["follow", "watch", "wait", "until"].some(f => p.flags.has(f))) return work();
  let said = false;
  return asking.run(() => {
    if (said) return;
    said = true;
    if (io.onEvent || (io.json && QUIET[name]!.events)) event(io, { event: "still_asking", of: "rightnow" });
    else if (!io.json) io.err(`${marks().wait} ${NOT_ANSWERED} This command ends by itself if none comes.`);
  }, work);
}

/** One request to RightNow with all its tries, timed for the command around it. */
export function timed<T>(ask: () => Promise<T>): Promise<T> {
  const say = asking.getStore();
  if (!say) return ask();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hold = (): void => clearTimeout(timer), go = (): void => { hold(); timer = setTimeout(say, STILL_ASKING_MS); timer.unref?.(); };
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
