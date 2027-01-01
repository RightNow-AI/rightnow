import { CliError } from "../core/errors.ts";
import type { Trace } from "../trace/trace.ts";

/**
 * `--traffic FILE`: the person's own trace played again to their engine, each request at its own time and with its own
 * lengths. A trace holds no text, so the words are made up. Requests that began alike in the traffic begin alike here
 * too, and the turns of one conversation begin with the same words, so what the engine still has from before counts.
 */

/** More words than this in one request are left out and told: making them up would hold up the ones beside it. */
const MOST_WORDS = 1_000_000;
export const TRAFFIC_SECONDS = 300, TRAFFIC_REQUESTS = 10_000;

export interface Planned { at: number; input: number; output: number; session: number; group: number; shared: number }
export interface Plan {
  requests: Planned[];
  /** Where the stretch begins in the trace, and how long it takes here. */
  from_ms: number;
  seconds: number;
  /** Rows of the stretch that ask for nothing that can be measured. */
  left_out: number;
  busiest_second: number;
}

/**
 * The busiest stretch of the traffic, since a server is bought for that one. `more` per cent more requests a second: the
 * very same requests in less time, so both measurements are the same work.
 */
export function planOf(t: Trace, o: { seconds: number; most: number; more: number }): Plan {
  const rows = t.rows, span = o.seconds * 1000;
  let best = 0, count = 0;
  for (let i = 0, j = 0; i < rows.length; i++) {
    while (j < rows.length && rows[j]![0] < rows[i]![0] + span) j++;
    if (j - i > count) { count = j - i; best = i; }
  }
  const from = rows[best]![0], faster = 1 + o.more / 100;
  const stretch = rows.slice(best, best + count), asked = stretch.filter(r => r[1] > 0 && r[1] <= MOST_WORDS && r[3] > 0);
  const requests = asked.slice(0, o.most).map(r => ({ at: (r[0] - from) / faster, input: r[1], output: r[3], session: r[5], group: r[6], shared: r[7] }));
  if (!requests.length) throw new CliError("trace_empty", "No request in this trace has both an input and an output.", "refused", "Check it with rightnow trace show.");
  let busiest = 0;
  for (let i = 0, j = 0; i < requests.length; i++) {
    while (j < requests.length && requests[j]!.at < requests[i]!.at + 1000) j++;
    busiest = Math.max(busiest, j - i);
  }
  return { requests, from_ms: from, seconds: Math.max(1, Math.ceil(requests.at(-1)!.at / 1000)), left_out: stretch.length - asked.length, busiest_second: busiest };
}

/** Half of them are not over it. */
export const middle = (values: number[]): number => values.sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1]!;

/** Made-up words in an order that only `seed` decides, so two requests can begin with the very same ones. */
function* wordsOf(seed: string, list: readonly string[]): Generator<string, never> {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  while (true) {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    yield list[((t ^ (t >>> 14)) >>> 0) % list.length]!;
  }
}

/** `salt` is new for each measurement: nothing that the engine kept of an earlier one begins like it. */
export function textOf(r: Planned, n: number, salt: string, perToken: number, list: readonly string[]): { prompt: string; words: number } {
  const words = Math.max(1, Math.round(r.input * perToken)), shared = r.group ? Math.min(words, Math.round(r.shared * perToken)) : 0;
  const out: string[] = [];
  const take = (seed: string, upTo: number) => { const from = wordsOf(`${salt} ${seed}`, list); while (out.length < upTo) out.push(from.next().value); };
  take(`group ${r.group}`, shared);
  take(r.session ? `session ${r.session}` : `request ${n}`, words);
  return { prompt: out.join(" "), words };
}

/**
 * Sends each request at its planned time, whatever the engine has answered by then: that is what a server meets. Only
 * `open` requests can be under way here, so past that one waits and is counted as late. Ends when the last answer is in,
 * when `more` says no, or at once on a stop.
 */
export async function play(o: { requests: readonly Planned[]; open: number; signal: AbortSignal; more: () => boolean; started: (at: number) => void; prepare: (i: number) => () => Promise<void> }): Promise<{ sent: number }> {
  const under = new Set<Promise<void>>();
  const pause = (ms: number) => new Promise<void>(done => {
    const end = () => { clearTimeout(timer); o.signal.removeEventListener("abort", end); done(); };
    const timer = setTimeout(end, ms);
    o.signal.addEventListener("abort", end, { once: true });
  });
  // The first words are made up before the clock starts.
  let next = o.prepare(0), sent = 0;
  const began = performance.now();
  o.started(began);
  for (const [i, r] of o.requests.entries()) {
    for (let left; (left = began + r.at - performance.now()) > 0 && !o.signal.aborted;) await pause(left);
    while (under.size >= o.open && !o.signal.aborted) await Promise.race(under);
    if (o.signal.aborted || !o.more()) break;
    const one: Promise<void> = next().finally(() => under.delete(one));
    under.add(one);
    sent++;
    if (i + 1 < o.requests.length) next = o.prepare(i + 1);
  }
  await Promise.all(under);
  return { sent };
}
