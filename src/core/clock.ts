/**
 * The clock a wait, a watch and a follow read and sleep on: the real one here, a test's stand-in in the tests. It lives
 * apart from remote.ts and logs/logs.ts so that neither has to load the other first.
 */
export interface WaitClock {
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
}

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

export const realClock: WaitClock = { now: () => Date.now(), sleep };
