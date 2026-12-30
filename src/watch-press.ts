import { bool, parse, str, type Parsed } from "./core/args.ts";
import { waitUntil, watchReads } from "./api/client.ts";
import { monoOf, realClock } from "./core/clock.ts";
import { retrySafe } from "./core/codes.ts";
import { blocksRetry, CliError } from "./core/errors.ts";
import { forOrder } from "./core/human.ts";
import { event, NEWS_EXIT, nextStep, type Io, type Next, type Result } from "./core/output.ts";
import { openingWatch } from "./logs/logs.ts";
import { newsExit, START_WAIT_MAX_S, startRetryDelay, startRetrySleep } from "./remote.ts";
import { AGENT_WAIT_S } from "./run-news.ts";
import { changedSay, type Changed } from "./start-review.ts";

/**
 * One command from the Start link to the run's end, for the background task of an agent (optimize --wait --until done).
 *
 * A person presses Start on the page and walks away. An agent that has to be told of the press, or that needs a second
 * command after it, leaves that run without anybody who waits on it. So this one waits for the press, says it, and goes
 * on as `rightnow run ID --wait --until done` in the same process. It only reads: it cannot press Start, it registers
 * nothing and it orders nothing, so the same line may run again after a lost connection or in a new session.
 */
type Run = (p: Parsed, io: Io) => Promise<Result>;
export interface WatchDeps {
  /** The Start wait itself: the optimize command. */
  start: Run;
  /** A command of this CLI by its words, in this process. */
  run: (argv: readonly string[], io: Io) => Promise<Result>;
}

export const followsPress = (p: Parsed): boolean => bool(p, "wait") && str(p, "until") === "done";

/** An error that is said in full already. forOrder would call it a Start without an answer. */
const said = (e: CliError): CliError => Object.assign(e, { watched: true });

/** The very same line, from the flags it came with. */
function sameLine(p: Parsed): Next {
  const flags = Object.fromEntries([...p.flags].filter(([name]) => name !== "json" && name !== "human"));
  return { ...nextStep(["optimize"], { name: "model", value: p.words[1]! }, flags), tool: null };
}

const NOT_REACHED = "RightNow did not answer for an hour. A run may have started. Run next in the background again: it only reads, and it finds the run if they pressed. Never submit again.";

export async function watchPress(p: Parsed, io: Io, d: WatchDeps): Promise<Result> {
  const tick = monoOf(realClock), began = tick();
  // An agent host can stop a longer background command without a word (run-news.ts). A person's terminal watches until the page ends.
  const own = io.json && io.entry !== "mcp", left = (): number => AGENT_WAIT_S - (tick() - began) / 1000;
  // No answer at all, and an answer that names the run while the run itself cannot be read: an hour of each.
  let lost: number | undefined, blind: number | undefined, pause = 0;
  const connection = openingWatch(io);
  for (;;) {
    let r: Result | undefined, error: unknown;
    if (own) io.watchS = Math.max(1, left());
    io.startConnection = connection;
    try { r = await watchReads(true, () => d.start(p, io)); } catch (e) { error = e; }
    finally { delete io.startConnection; }
    const found = (r?.data ?? {}) as { id?: string; changed_on_page?: readonly Changed[] };
    if (r && typeof found.id === "string" && !r.exit?.match(/^(?:network|refused|stopped)$/)) {
      connection.back();
      // The run's own wait has what is left of it, and a minute at the least.
      if (own) io.watchS = Math.max(60, left());
      return follow(p, r, found.id, found.changed_on_page ?? [], io, d);
    }
    // The press has its run, and only the read of it was lost: the reference still names it, so the same read goes again.
    const unread = !!r && typeof found.id === "string" && r.exit === "network" && !io.signal?.aborted;
    if (r && !unread) return own && left() <= 1 && !io.signal?.aborted && r.exit === "network" && (r.data as { start_state?: unknown }).start_state === "pending" ? stillWatched(p, r) : r;
    const again = error ?? new CliError("network", "RightNow could not be read.", "network");
    if (io.signal?.aborted) throw again;
    // Anything but a lost answer throws here, and stands as the wait said it.
    pause = startRetryDelay(again, pause || 2_500);
    const rest = startRetrySleep(again, pause);
    const since = unread ? (blind ??= tick()) : (lost ??= tick());
    // The reference was answered, so whatever was lost before it is over.
    if (unread) lost = undefined;
    const wait = waitUntil(again, realClock.now());
    const beyond = tick() + rest - since > START_WAIT_MAX_S * 1000;
    if (wait && ((own && rest >= left() * 1000) || (beyond && (io.json || !io.tty?.err)))) {
      const e = again as CliError;
      if (e.data?.order_id) throw said(e);
      throw said(new CliError(e.code, e.message, e.exit, `${wait} Then repeat the same watch. Do not submit again.`,
        { data: { ...e.data, start_unconfirmed: true }, next: [sameLine(p)] }));
    }
    if (!wait && beyond) {
      if (r) return r;
      const e = again as CliError;
      throw said(new CliError(e.code, e.message, e.exit, NOT_REACHED, { data: { ...e.data, start_unconfirmed: true }, next: [sameLine(p)] }));
    }
    connection.lost(again);
    const due = tick() + rest;
    for (let ms = due - tick(); ms > 0 && !io.signal?.aborted; ms = due - tick()) await realClock.sleep(Math.min(2_147_483_647, Math.ceil(ms)), io.signal);
    if (io.signal?.aborted) throw again;
  }
}

/** Its own limit was reached and nothing happened that a person has to hear: the same line again, at once. What a refused press or an open payment needs stays as the wait said it. */
const WATCH_AGAIN = "Nothing new for the person: tell them nothing of this. Run next again now, in the background: it goes on watching for their press.";
function stillWatched(p: Parsed, r: Result): Result {
  const data = r.data as Record<string, unknown>, quiet = (data.last_press === undefined || data.last_press_told === true) && data.waiting_for === undefined;
  return { ...r, ...(newsExit(p) && { exit: "ok" as const }), data: { ...data, ...(quiet && { next_step: WATCH_AGAIN }) }, next: [sameLine(p)] };
}

/** The run itself. What is known of it stays with every answer from here on: a Start that has its run is never unconfirmed again. */
async function follow(p: Parsed, r: Result, id: string, changed: readonly Changed[], io: Io, d: WatchDeps): Promise<Result> {
  const other = changedSay(changed);
  event(io, { event: "run_started", id, say: ["The run has started.", other].filter(Boolean).join(" "), ...(changed.length && { changed_on_page: changed }) });
  const step = r.next![0]!;
  // Nobody has told the person anything of this run yet, so its GPU work is news even where it has begun already (run-news.ts).
  const wait = [...step.argv.slice(1).filter(w => w !== "--json"), "--wait", "--until", "done", "--told", "press", ...(p.flags.has(NEWS_EXIT) ? [`--${NEWS_EXIT}`, "0"] : [])];
  try {
    const end = await d.run(wait, io);
    const data = end.data as Record<string, unknown>;
    const told = other && `${other} Say this to the person too.`;
    return { ...end, data: { ...data, started: true, ...(changed.length && { changed_on_page: changed }),
      ...(told && { next_step: [told, data.next_step].filter(Boolean).join(" ") }) } };
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    const flags = parse(wait, new Set(["wait"])).flags;
    const known = { ...e.data, id, started: true };
    const again = retrySafe(e.code) && !blocksRetry(e) ? [{ ...step, argv: [step.argv[0]!, ...wait, "--json"], arguments: { ...step.arguments, wait: true, until: "done", told: "press" } }] : e.next;
    throw said(forOrder(Object.assign(new CliError(e.code, e.message, e.exit, e.hint, { data: known, human: e.human, next: again, retry: e.retry })), ["run"], undefined, flags));
  }
}
