/**
 * The clock a wait, a watch and a follow read and sleep on: the real one here, a test's stand-in in the tests. It lives
 * apart from remote.ts and logs/logs.ts so that neither has to load the other first.
 */
export interface WaitClock {
  now: () => number;
  /**
   * A clock that only moves forward, whatever the wall clock does (a time sync after a laptop wakes sets it back or
   * on): how long a wait has lasted and how long it has left are counted on it. Absent: `now`.
   */
  mono?: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
}

/** The clock a wait counts its own time on: the clock's own forward-only reading, else its `now`. */
export const monoOf = (c: WaitClock): (() => number) => c.mono ?? c.now;

/** A sleep that ends early when `signal` stops it, and leaves no timer behind. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal?.aborted) return done();
    const end = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", end);
      done();
    };
    const timer = setTimeout(end, Math.max(0, ms));
    signal?.addEventListener("abort", end, { once: true });
  });
}

export const realClock: WaitClock = { now: () => Date.now(), mono: () => Bun.nanoseconds() / 1e6, sleep };
