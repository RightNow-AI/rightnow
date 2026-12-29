import { personsScreen } from "./screen.ts";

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

/** The longest wait that RightNow's Retry-After is told as: a day, said whole. */
export const RETRY_MOST_S = 86_400;
/** The longest a watch or a follow sleeps on such a wait before it looks again. */
export const RETRY_SLEEP_S = 3600;

/**
 * The draw that spreads the pauses between tries (0 to 1; api/client.ts spreadMs), so many machines that meet one outage do
 * not all come back at the same instant. `asked`: RightNow named the pause. A test may set it, to read a pause exactly.
 */
export const spread = { draw: (_asked: boolean): number => Math.random() };

/**
 * The pause before the next look where RightNow named none: five seconds in the first two minutes, then 15, and after half an
 * hour 60. A pause that RightNow names comes before it, always. `quietMs`: since the wait began, or since RightNow last named
 * one. `leftMs`: what is left of the wait. The last look is five seconds before its end, so a longer pause hides nothing there.
 */
export function unnamedPause(quietMs: number, leftMs = Infinity): number {
  const pause = quietMs < 120_000 ? 5_000 : quietMs < 1_800_000 ? 15_000 : 60_000;
  return leftMs <= pause ? Math.max(5_000, leftMs - 5_000) : pause;
}

/**
 * A span of whole seconds as a person reads it: 45 s, 10 min, 6 h, 1 min 30 s. Nothing is cut off, so "at most 1 min 30 s"
 * never reads as a shorter wait than the one that runs.
 */
export function span(s: number): string {
  if (s < 60) return `${s} s`;
  const parts = [[Math.floor(s / 3600), "h"], [Math.floor((s % 3600) / 60), "min"], [s % 60, "s"]] as const;
  return parts.filter(([n]) => n > 0).map(([n, u]) => `${n} ${u}`).join(" ");
}

/** A moment by this computer's clock, as short as it can be: the day stands in it only where it is not the day of `now`. */
export function shortTime(at: number, now: number): string {
  const d = new Date(at), time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString("en-GB", { weekday: "long" })}, ${d.getDate()} ${d.toLocaleDateString("en-GB", { month: "long" })}, ${time}`;
}

/** A moment for whoever reads it: at a person's own terminal by this computer's clock, everywhere else its date and minute in UTC. One clock on one screen. */
export function whenHere(utc: string | number, now = Date.now()): string {
  const at = typeof utc === "number" ? utc : Date.parse(utc);
  if (Number.isNaN(at)) return String(utc);
  return personsScreen() ? shortTime(at, now) : `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** The hour and the day of one moment apart, for a sentence that names one of them or both. By the same clock as whenHere. */
export function hourAndDay(utc: string): { hour: string; day: string } {
  const d = new Date(utc), here = personsScreen(), pad = (n: number): string => String(n).padStart(2, "0");
  return { hour: here ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.toISOString().slice(11, 16)} UTC`,
    day: d.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(!here && { timeZone: "UTC" }) }) };
}

/** The same behind "on" or "at": an hour of today takes the second one. */
export const onWhen = (utc: string, now = Date.now()): string => { const when = whenHere(utc, now); return `${/^\d\d:\d\d$/.test(when) ? "at" : "on"} ${when}`; };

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
