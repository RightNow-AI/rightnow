import { bool, num, only, str, type Parsed } from "../core/args.ts";
import { positional } from "../core/files.ts";
import { CliError, usage } from "../core/errors.ts";
import { event, nextLine, nextStep, personHint, type Io, type Next, type Result } from "../core/output.ts";
import { colourOn, dimLine, marks } from "../core/style.ts";
import { unreadable4xx, utcTime } from "../api/client.ts";
import { monoOf, realClock, type WaitClock } from "../core/clock.ts";
import { authed, current, type Session } from "../auth/session.ts";
import { ID } from "../kit/manifest.ts";
import { LIVE_STAGES, readRunLive, runLiveLines, stagePhrase, type RunLive } from "../run-live.ts";
import type { Command } from "../commands.ts";

/**
 * `rightnow logs RUN`: what the run is doing. A person first reads the run as its page shows it (run-live.ts, from one
 * read of its detail), then its log (GET /optimizations/{id}/events, the same pages the run page reads), one line an
 * event: the time, the stage's phrase and the status. The step each event names stays in --json, never on a person's
 * line. Events come oldest first, the cursor `next` chains pages, and `--follow` keeps reading from it while the run may
 * still post. Every member is checked here against a closed shape (a word field must be lowercase words with
 * underscores, a number finite, a time in one fixed form), so nothing a fault wrote reaches a terminal or an agent: a
 * member that does not fit reads unknown, null, or is dropped. Nothing is sent anywhere: the command only reads the run.
 */

/** One event's members, all closed words and numbers. `source` "box" is the person's machine, any other the engine. */
export interface RunEvent {
  source: string;
  seq: number | null;
  at_utc: string | null;
  stage: string;
  step: string;
  status: string;
  eta_s: number | null;
  estimate: boolean | null;
  deadline_at: string | null;
  still: boolean | null;
  waited_s: number | null;
  gpu: string | null;
  count: number | null;
  code: string | null;
  class: string | null;
  action: string | null;
  kit_sha256: string | null;
  kit_bytes: number | null;
}

/** A page of /optimizations/{id}/events as the CLI reads it: only the members named here are kept. */
export interface EventsPage {
  schema: string;
  id: string;
  order_state: string;
  more_expected: boolean;
  attempt: number | null;
  restarted: boolean;
  events: RunEvent[];
  next: string | null;
  more: boolean;
  /** How long RightNow asks a follower to wait before it reads again, or null when nothing moves any more. Absent when the server does not say. */
  poll_after_s?: number | null;
}

/** A word field of an event: lowercase words with underscores, at most 41 characters. */
const WORD = /^[a-z][a-z0-9_]{0,40}$/;

/** A cursor the CLI hands back out: letters, digits, dots, underscores and dashes, at most 200 characters. */
export const CURSOR = /^[A-Za-z0-9._-]{1,200}$/;

/** A kit's sha256 kept only as 64 hex characters, never anything else a fault wrote. */
const HEX64 = /^[0-9a-f]{64}$/;

/** The seconds one follow round waits before it reads again, when RightNow does not say. */
const FOLLOW_SLEEP_MS = 5_000;
/** RightNow's pace, kept between 1 s and a minute for a person who watches the log. */
const FOLLOW_MIN_MS = 1_000;
const FOLLOW_MAX_MS = 60_000;
/**
 * The pace an agent that reads on with --after is handed (data.poll_after_s): RightNow's own, kept between 1 s and 5
 * minutes, as a wait keeps it (remote.ts).
 */
const AGENT_PACE_MIN_S = 1;
const AGENT_PACE_MAX_S = 300;

/** The most events --tail shows, and the most a follow's final document keeps: the last ones read. */
const TAIL_MAX = 1_000;

/**
 * A follow that lost RightNow tries again after 1 s, then 2, 4 and so on up to a minute between tries, on top of the
 * client's own two quick tries. In a terminal it keeps trying until RightNow answers or the person presses Ctrl-C. In a
 * pipe, under --json or in an agent's shell it gives up this long after the last read that answered. A run --watch
 * keeps the same rule (remote.ts watchRun).
 */
export const RECONNECT_FIRST_MS = 1_000;
export const RECONNECT_MAX_MS = 60_000;

/** A UTC clock time, as HH:MM:SS. */
const clockUtc = (ms: number): string => new Date(ms).toISOString().slice(11, 19);

/**
 * The one line a follow says when it lost RightNow: when (`at`, left out where the line already carries its time),
 * and how long it tries (for ever where `endless`, else up to RECONNECT_GIVE_UP_MS).
 */
export const lostLine = (at: number | null, endless: boolean): string =>
  `Lost RightNow${at === null ? "" : ` at ${clockUtc(at)} UTC`}, trying again${endless ? "" : ` for up to ${RECONNECT_GIVE_UP_MS / 60_000} min`}. Ctrl-C stops following, not the run.`;

/** The one line a follow says once RightNow answers again. */
export const backLine = (at: number | null): string => `Back${at === null ? "" : ` at ${clockUtc(at)} UTC`}, following again.`;
export const RECONNECT_GIVE_UP_MS = 600_000;

/** A word field as the API sends it, else "unknown": a field that fails its check never blocks the other members. */
function wordOf(v: unknown): string {
  return typeof v === "string" && WORD.test(v) ? v : "unknown";
}

/** A finite number, else null: a value too large for a number reads as absent. */
function numOf(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** A flag the server sends as true or false, else null (a "false" string is not a flag). */
function flagOf(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

/**
 * A GPU name as the line shows it (they carry capitals: "NVIDIA B200"): no control character, so no escape sequence
 * redraws a terminal, and at most 64 characters. Null when absent or not clean.
 */
function gpuOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const clean = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
  return clean !== "" && clean.length <= 64 ? clean : null;
}

/** One event read member by member, so a hostile value can only spoil its own member, never the line or the page. */
export function readEvent(e: unknown): RunEvent {
  const o = (e ?? {}) as Record<string, unknown>;
  const tagged = o.code !== undefined && o.code !== null;
  return {
    source: wordOf(o.source),
    seq: numOf(o.seq),
    at_utc: utcTime(o.at_utc),
    stage: wordOf(o.stage),
    step: wordOf(o.step),
    status: wordOf(o.status),
    eta_s: numOf(o.eta_s),
    estimate: flagOf(o.estimate),
    deadline_at: utcTime(o.deadline_at),
    still: flagOf(o.still),
    waited_s: numOf(o.waited_s),
    gpu: gpuOf(o.gpu),
    count: numOf(o.count),
    code: tagged ? wordOf(o.code) : null,
    class: tagged ? wordOf(o.class) : null,
    action: tagged ? wordOf(o.action) : null,
    kit_sha256: typeof o.kit_sha256 === "string" && HEX64.test(o.kit_sha256) ? o.kit_sha256 : null,
    kit_bytes: numOf(o.kit_bytes),
  };
}

/** One page read member by member: a page that is not an object reads as an empty one, so a follow never hangs on it. */
export function pageFrom(b: unknown): EventsPage {
  const o = (b ?? {}) as Record<string, unknown>;
  return {
    schema: typeof o.schema === "string" ? o.schema.slice(0, 60) : "",
    id: typeof o.id === "string" ? o.id.slice(0, 64) : "",
    order_state: wordOf(o.order_state),
    more_expected: o.more_expected === true,
    attempt: numOf(o.attempt),
    restarted: o.restarted === true,
    events: Array.isArray(o.events) ? o.events.map(readEvent) : [],
    next: typeof o.next === "string" && CURSOR.test(o.next) ? o.next : null,
    more: o.more === true,
    ...(o.poll_after_s === null ? { poll_after_s: null } : typeof o.poll_after_s === "number" && Number.isFinite(o.poll_after_s) && o.poll_after_s >= 0 ? { poll_after_s: o.poll_after_s } : {}),
  };
}

/** The most pages one round reads (200 events each) before it hands the rest to the next round. */
const PAGES_PER_ROUND = 1_000;

/**
 * Adds `items` to the end of `list` one at a time, never spread as a call's arguments (a page far larger than asked
 * would overflow the stack), and keeps only the last `cap` when there is one.
 */
function append<T>(list: T[], items: readonly T[], cap: number | null): void {
  for (let i = cap === null ? 0 : Math.max(0, items.length - cap); i < items.length; i++) list.push(items[i]!);
  if (cap !== null && list.length > cap) list.splice(0, list.length - cap);
}

/** The query string of one read: the cursor when there is one, and the page size, always 200. */
function eventsQuery(after: string | null): string {
  const q = new URLSearchParams();
  if (after !== null) q.set("after", after);
  q.set("limit", "200");
  return q.toString();
}

/**
 * The run as its page shows it, from one read of its detail (its `live` member), or null: a detail that does not answer
 * or names no live view leaves only the log.
 */
async function readLive(session: Session, id: string, signal?: AbortSignal): Promise<RunLive | null> {
  try {
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}/detail`, timeoutMs: 15_000, ...(signal ? { signal } : {}) });
    return readRunLive(r.body?.live);
  } catch {
    return null;
  }
}

/**
 * Whether the run's result is held back for review (remote.ts underReview, the one rule `rightnow run` reads), from one
 * read of the run beside its detail: the live view knows no review hold. A read that does not answer counts as held, so
 * the view then names no gain, outputs or result rather than one RightNow may be holding back. remote.ts is loaded here
 * only, when a person reads the view: it imports this file.
 */
async function heldForReview(session: Session, id: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const { readRun, underReview } = await import("../remote.ts");
    return underReview(await readRun(session, id, { timeoutMs: 15_000, ...(signal ? { signal } : {}) }));
  } catch {
    return true;
  }
}

/**
 * One GET of the run's events. The path carries the query, the way readRun calls its route. A cursor or a limit the
 * server does not take answers 400 invalid_request, and another workspace's run or an unknown one answers 404: the
 * client throws both with their own codes.
 */
async function readPage(session: Session, id: string, after: string | null, signal?: AbortSignal): Promise<EventsPage> {
  const r = await authed<Record<string, unknown>>(session, {
    method: "GET",
    path: `/optimizations/${id}/events?${eventsQuery(after)}`,
    ...(signal ? { signal } : {}),
  });
  return pageFrom(r.body ?? {});
}

/** A stage, step or status as words: underscores become spaces. "wait_gpu" reads "wait gpu". */
const asWords = (s: string): string => s.replaceAll("_", " ");

/**
 * The steps whose own word is a machine's, said as a buyer reads them. The JSON keeps RightNow's closed word; every
 * other step reads as its word with spaces (asWords).
 */
const STEP_SAY: Readonly<Record<string, string>> = {
  kernel_map_read: "kernels planned",
  kernel_candidate_tested: "kernel tried",
  box_started: "GPU started",
  leased: "GPU reserved",
  sheet_written: "results written",
  host_ended: "GPU released",
};

/** A step as a person reads it (STEP_SAY, else `plain`: its word with spaces, as a log line says it). */
export const stepSay = (step: string, plain: (s: string) => string = asWords): string => (Object.hasOwn(STEP_SAY, step) ? STEP_SAY[step]! : plain(step));

/** The run's stages, in the order a run goes through them: the server's own closed words, one list with the live view's. */
export const RUN_STAGES = LIVE_STAGES;

/** The steps a line may name: the run's own closed steps and the run host's, as the server keeps them. */
export const RUN_STEPS = [
  "box_started", "model_checked", "gpu_checked", "run_planned", "stock_measured", "stock_answers_recorded", "kernel_map_read",
  "kernel_candidate_tested", "kernel_candidate_proven", "kernel_measured", "kernel_kept", "kernel_not_kept", "kernel_measure_again",
  "kernel_work_closed", "setup_measured", "setup_kept", "setup_not_kept", "setup_measure_again", "serving_setup_closed", "final_measured",
  "final_confirmed", "final_not_confirmed", "confirming_closed", "sheet_written", "kit_built", "kit_verified", "run_ended",
  "leased", "fetching_weights", "gpu_starting", "finishing", "host_ended",
] as const;

/** A step's closed statuses. */
export const RUN_STATUSES: readonly string[] = ["started", "done", "skipped", "failed"];

/** The longest word of a closed list: a column of it is this wide, so every line of a log or a watch lines up. */
const widest = (list: readonly string[]): number => Math.max(...list.map((w) => w.length));

/**
 * The width of a run --watch's stage column (remote.ts), so a host line with an eta and the host's GPUs stays within 80
 * columns. Fixed, not measured from the lines, so a line printed later lines up with the ones before it.
 */
export const RUN_STAGE_W = 14;

/** A log line's stage, as a person reads it: the stage's phrase, or a word that is not a stage with spaces. */
const phraseOf = (stage: string): string => stagePhrase(stage) ?? asWords(stage);

/**
 * The width of a log line's stage and status columns: the longest stage phrase and the longest closed status. Fixed, so a
 * line that --follow prints later lines up with the ones before it, and a host line with an eta and the host's GPUs
 * stays within 80 columns. A word longer than its column pushes only its own line along.
 */
const PHRASE_W = widest(RUN_STAGES.map(phraseOf));
const STATUS_W = widest(RUN_STATUSES);

/** The clock time of at_utc, as HH:MM:SS, or the placeholder when the time did not read. */
function clockTime(at_utc: string | null): string {
  return at_utc === null ? "--:--:--" : at_utc.slice(11, 19);
}

/**
 * The one header row above a log's lines, on stdout where the times are: it names the zone once, the way runs says
 * Created (UTC). Each head sits over its column: "UTC time" (as wide as HH:MM:SS) over the time, and Stage and Status
 * over theirs. The date is its own line when the day changes.
 */
export const LOG_HEAD = `UTC time  ${"Stage".padEnd(PHRASE_W)}  Status`;

/** The eta part of the line: ~N min left, or null when there is no eta to show. */
function etaText(eta_s: number | null): string | null {
  return eta_s === null ? null : `~${Math.max(0, Math.round(eta_s / 60))} min left`;
}

/** A host event's GPUs, the vendor's word left off: "1x NVIDIA B200" reads "1x B200". */
function gpuText(e: RunEvent): string | null {
  return e.gpu !== null && e.count !== null ? `${e.count}x ${e.gpu.replace(/^NVIDIA /, "")}` : null;
}

/**
 * The human line for one event: its UTC time, then the stage's phrase (queued reads "Waiting for a GPU", kernel work
 * "Optimizing") and the status as words in columns, then the eta and a host event's GPUs. The event's step is never on
 * it: a step is the run's own word, kept in --json. A line of a new UTC day keeps its columns under the header's: the
 * day is said on its own line before it (dayLine, followLogs says it).
 */
export function eventLine(e: RunEvent): string {
  const rest = [etaText(e.eta_s), gpuText(e)].filter((x): x is string => x !== null).join(", ");
  return `${clockTime(e.at_utc)}  ${phraseOf(e.stage).padEnd(PHRASE_W)}  ${asWords(e.status).padEnd(STATUS_W)}  ${rest}`.trimEnd();
}

/** The line that names a new UTC day above the first line of that day, and nothing else: MM-DD. */
export function dayLine(at_utc: string): string {
  return at_utc.slice(5, 10);
}

/** The line to read on from where a read ended: --follow while the run may still post, and the cursor when there is one. */
function readOnLine(id: string, next: string | null, follow: boolean): string {
  return `Next: rightnow logs ${id}${follow ? " --follow" : ""}${next === null ? "" : ` --after ${next}`}`;
}

/**
 * A failure a follow waits out: RightNow not reached, RightNow busy, answering 5xx or 408 or an answer that is not
 * JSON, or RightNow asking this machine to wait. Never a sign-in, a run that is not there, a refusal, any other 4xx, a
 * proxy's or a firewall's refusal or an outdated CLI: those end the follow at once (resumable below says with which step).
 */
export function passing(e: unknown): boolean {
  if (!(e instanceof CliError) || e.exit !== "network") return false;
  return ((e.code === "network" || e.code === "server") && !unreadable4xx(e)) || e.code === "rate_limited";
}

/** The step that follows a run's log: the same read, from the cursor this one ended on. */
function followAgain(id: string, after: string | null, follow: boolean): Next {
  return nextStep(["logs"], { name: "id", value: id }, { ...(follow ? { follow: true } : {}), after: after ?? undefined });
}

/** How a call that cannot follow reads on: once, then again from its cursor at RightNow's pace, never at once. */
const OVER_MCP = "Over MCP, read once, wait data.poll_after_s seconds, then call again with --after <data.next>.";

/** The follow param, marked mcp: false the way deploy's start flag is: a tool call that never returns would hang an agent. */
const FOLLOW_PARAM = {
  name: "follow",
  type: "boolean" as const,
  mcp: false as const,
  description:
    `Keep reading while the run may still post: new events appear as they are posted. Stops with Ctrl-C (the run goes on). ${OVER_MCP}`,
};

/** The one command: rightnow logs RUN [--follow] [--tail N] [--after CURSOR] [--json]. */
export const LOGS_COMMAND: Command = {
  words: ["logs"],
  summary: "What a run is doing. A person first reads it as its run page shows it (what it does now, each try kept or dropped, the best beside stock, the money), then its log, one line an event with its stage, status and how long is left. --json and MCP return the log's events alone, each with its step. Reads only.",
  params: [
    { name: "id", type: "string", positional: true, required: true, description: "The run id (rightnow runs --json, data.items[].id)." },
    FOLLOW_PARAM,
    { name: "tail", type: "number", description: "Show only the last N events read so far, 1 to 1000 (default 100 without --follow, all of them with --follow)." },
    { name: "after", type: "string", description: "Start after a cursor an earlier call gave back (data.next), data.poll_after_s seconds after that call. The cursor is opaque." },
  ],
  booleans: ["follow"],
  readOnly: true,
  async run(p: Parsed, io: Io): Promise<Result> {
    only(p, ["follow", "tail", "after"]);
    const id = positional(p, 1, "run id");
    if (!ID.test(id)) throw usage("That is not a run id.", "Find it with: rightnow runs --json");
    const tail = num(p, "tail", 1, TAIL_MAX);
    if (tail !== undefined && !Number.isInteger(tail)) throw usage("--tail takes a whole number from 1 to 1000.");
    const after = str(p, "after");
    if (after !== undefined && !CURSOR.test(after)) {
      throw usage("--after takes the cursor an earlier rightnow logs gave back.", "Run it again without --after for the run's whole log.");
    }
    const session = await current();
    return followLogs({ session, id, io, follow: bool(p, "follow"), tail: tail ?? null, after: after ?? null });
  },
};

/**
 * The body of `rightnow logs`, and the tests' way in. It reads pages of 200 until the page says `more` is false, shows
 * the last `tail` events read, and with --follow keeps reading from `next` while `more_expected` is true, showing only
 * the new events of each round. Stopped from outside (Ctrl-C, an MCP cancel), it hands the cursor back out with the
 * resume line, the way a run --watch does.
 */
export async function followLogs(o: {
  session: Session;
  id: string;
  io: Io;
  follow: boolean;
  tail: number | null;
  after: string | null;
  clock?: WaitClock;
}): Promise<Result> {
  const { io, id, session } = o;
  const clock = o.clock ?? realClock;
  const tail = o.tail ?? (o.follow ? null : 100);
  // Over MCP, --follow is refused before anything is read: a tool call that never returns would hang the agent.
  if (o.follow && io.waitCapS !== undefined) {
    throw usage("--follow is not read over MCP.", OVER_MCP);
  }
  // The cursor is opaque and checked wherever it comes in: a value outside its shape is refused before any read.
  if (o.after !== null && !CURSOR.test(o.after)) {
    throw usage("--after takes the cursor an earlier rightnow logs gave back.", "Run it again without --after for the run's whole log.");
  }
  // The events go to stdout, so a pipe or a file gets them. With --follow, one line on stderr says how to stop.
  if (!io.json && o.follow) io.err(`Following ${id}. Ctrl-C stops following, not the run.`);

  let cursor = o.after;
  let attempt: number | null = null;
  let restarted = false;
  let orderState = "";
  let moreExpected = false;
  let next: string | null = null;
  let more = false;
  let pace: number | null | undefined;
  // The last round stopped with pages still to read (its page bound, or the call's time over MCP).
  let pagesLeft = false;
  // What the result keeps: the last `tail` events, and a follow without --tail its last TAIL_MAX. Each event of a
  // follow has gone out once as it came, so its final document never holds the whole log.
  const shown: RunEvent[] = [];
  const keep = tail ?? TAIL_MAX;
  // Over MCP one call ends by io.waitCapS: a read of pages that never end hands back the cursor it reached by then.
  const mono = monoOf(clock);
  const endBy = io.waitCapS === undefined ? null : mono() + io.waitCapS * 1000;

  // One round: pages of 200 until `more` is false, keeping only the last tail events. Events are never shown twice:
  // each round starts at the cursor the last one ended on. A page that names no way on (no next, or the same cursor it
  // was asked for) ends the round too: asking it again would read the same page back, or never end. So does a page that
  // brought no event: it is where the log ends for now, and the next read waits RightNow's pace, the follow's own at
  // least. A page that points back to a cursor this round sent ends the read with code server. Only a whole round
  // moves the cursor and the run's members: a read that fails part way leaves them where the shown events end, so a
  // read again, or the resume line, never skips the pages read before the failure.
  const readPages = async (signal?: AbortSignal): Promise<RunEvent[]> => {
    const fresh: RunEvent[] = [];
    let at = cursor;
    let sawRestart = false;
    let last: EventsPage;
    let ends: string | null;
    let left = false;
    // The cursors this round sent: a page that points back to one of them would read the same pages again, without end.
    const sentHere = new Set<string | null>();
    for (let pages = 1; ; pages++) {
      const sent = at;
      sentHere.add(sent);
      const page = await readPage(session, id, at, signal);
      last = page;
      sawRestart = sawRestart || page.restarted;
      ends = page.next ?? sent;
      // A single read shows only its last `tail` events: it keeps no more than that while it reads.
      append(fresh, page.events, !o.follow ? tail : null);
      // A page that says more and names a cursor this round already sent would read the same pages again. It is checked
      // before any end of the round, a page with no event included: ending there would start the next read at that old
      // cursor, and show its events twice.
      if (page.more && page.next !== null && page.next !== sent && sentHere.has(page.next)) {
        throw new CliError("server", "RightNow's log pages pointed back to a page already read, so the read stopped.", "network", "Wait a minute, then run the same command again.");
      }
      // The cursor moves to `next` even when the page ends here, so a follow round reads on from where this one ended.
      if (!page.more || page.next === null || page.next === sent || page.events.length === 0) {
        at = ends;
        break;
      }
      at = page.next;
      // A round reads at most PAGES_PER_ROUND pages, and over MCP only until the call's time is up: the rest is read on
      // from here, by the next round or the --after read.
      if (pages >= PAGES_PER_ROUND || (endBy !== null && mono() >= endBy)) {
        ends = at;
        left = true;
        break;
      }
    }
    attempt = last.attempt;
    restarted = restarted || sawRestart;
    orderState = last.order_state;
    moreExpected = last.more_expected;
    next = ends;
    more = last.more;
    // A page that says more carries RightNow's pace 0 (read on at once). A round that ends at one with no event declined
    // that read, so the next read waits the follow's own pace at least, never the 1 s floor.
    pace = last.more && last.events.length === 0 && typeof last.poll_after_s === "number" ? Math.max(last.poll_after_s, FOLLOW_SLEEP_MS / 1000) : last.poll_after_s;
    pagesLeft = left;
    cursor = at;
    append(shown, fresh, keep);
    return fresh;
  };

  /**
   * How long an agent waits before it reads on with --after (data.poll_after_s): at once (1 s) while pages wait to be
   * read, else RightNow's pace kept between 1 s and 5 minutes, or the follow's own when RightNow does not say. Null when
   * the log posts nothing more, or RightNow says nothing moves any more: next is then the run's result.
   */
  const pollAfterS = (): number | null => {
    if (pagesLeft) return AGENT_PACE_MIN_S;
    if ((!moreExpected && !more) || pace === null) return null;
    if (pace === undefined) return FOLLOW_SLEEP_MS / 1000;
    return Math.min(AGENT_PACE_MAX_S, Math.max(AGENT_PACE_MIN_S, pace));
  };

  // A person reads the run as its page shows it first, from one read of its detail: what it does now, its tries, the best
  // beside stock and the money. --json and MCP keep the log alone, and a detail that does not answer leaves the log. A
  // result held back for review (or a run read that does not answer) names no gain, outputs or result, as `rightnow run`.
  let liveSaid = false;
  if (!io.json) {
    const [live, review] = await Promise.all([readLive(session, id, io.signal), heldForReview(session, id, io.signal)]);
    if (live !== null) {
      for (const line of runLiveLines(live, { review })) io.out(line);
      liveSaid = true;
    }
  }

  // A person reads the zone once, in a header row above the first event line, and the date on its own line before the
  // first line and whenever its UTC day is not the day of the line before it. The JSON keeps at_utc as it is.
  let headed = false;
  let lastDay: string | null = null;
  const say = (e: RunEvent): void => {
    if (!io.json) {
      if (!headed) {
        // One empty line between the run's view and its log.
        if (liveSaid) io.out("");
        io.out(LOG_HEAD);
      }
      headed = true;
      const day = e.at_utc === null ? null : e.at_utc.slice(0, 10);
      if (day !== null && day !== lastDay) io.out(dimLine(dayLine(e.at_utc!), colourOn(io.tty?.out === true)));
      io.out(eventLine(e));
      if (day !== null) lastDay = day;
    }
    // Only a follow says each event as it comes: a single read hands every event back once, in data.events.
    if (o.follow) event(io, { event: "run_log", ...e });
  };

  // A run that started again is said once, above its events, the way a watch says its pay block once: on the first
  // round that saw it, whenever that is.
  let saidRestarted = false;
  const sayRestarted = (): void => {
    if (saidRestarted || !restarted) return;
    saidRestarted = true;
    if (!io.json) io.out(`${marks().going} attempt ${attempt ?? 0}: the run started again`);
    if (o.follow) event(io, { event: "run_restarted", attempt: attempt ?? 0 });
  };

  // The first round says its last `tail` events, and a follow without --tail every event it read.
  const first = await readPages(io.signal);
  sayRestarted();
  for (const e of tail === null ? first : shown) say(e);

  const data = (): Record<string, unknown> => ({
    schema: "rightnow-logs.v1",
    run: id,
    attempt,
    restarted,
    order_state: orderState,
    more_expected: moreExpected,
    events: shown,
    next,
    poll_after_s: pollAfterS(),
    following,
  });

  // --follow keeps reading from next while the run may still post. Only the new events of each round are shown.
  let following = false;
  if (o.follow && (moreExpected || more) && pace !== null) {
    following = true;
    // A follow outlives a lost connection (a laptop that slept, a network that dropped): it reads again from its cursor
    // until RightNow answers. Without a terminal it gives up RECONNECT_GIVE_UP_MS after the last read that answered.
    let lastOk = clock.now();
    const endless = !io.json && io.tty?.err === true;
    const dim = (s: string): string => dimLine(s, colourOn(io.tty?.err === true));
    // A failure that ends the follow keeps its place: the same error, with the read-on step from the last event shown. A
    // refusal names no such step, since the same read would be refused again (an outdated CLI reads on once updated).
    const resumable = (e: unknown): unknown => {
      if (!(e instanceof CliError)) return e;
      if (e.exit === "refused" && e.code !== "cli_outdated") return e;
      const again = new CliError(e.code, e.message, e.exit, e.hint, { next: [...(e.next ?? []), followAgain(id, next, true)], data: e.data, human: e.human });
      return Object.assign(again, { person: `${personHint(e, "logs")}\n${readOnLine(id, next, true)}` });
    };
    // Reads again with a growing pause until a round answers. Null when stopped from outside while it waits.
    const reconnect = async (first: unknown): Promise<RunEvent[] | null> => {
      let failed = first;
      for (let n = 1; ; n++) {
        if (!passing(failed)) throw resumable(failed);
        const gone = clock.now() - lastOk;
        if (!endless && gone >= RECONNECT_GIVE_UP_MS) throw resumable(failed);
        const asked = failed instanceof CliError && typeof failed.data?.retry_after_s === "number" ? failed.data.retry_after_s * 1000 : 0;
        const pause = Math.max(asked, Math.min(RECONNECT_MAX_MS, RECONNECT_FIRST_MS * 2 ** (n - 1)));
        if (n === 1 && !io.json) {
          io.err(dim(lostLine(clock.now(), endless)));
        }
        event(io, { event: "reconnecting", attempt: n, last_ok_utc: `${new Date(lastOk).toISOString().slice(0, 19)}Z` });
        await clock.sleep(endless ? pause : Math.min(pause, RECONNECT_GIVE_UP_MS - gone), io.signal);
        if (io.signal?.aborted) return null;
        try {
          const fresh = await readPages(io.signal);
          if (!io.json) io.err(dim(backLine(clock.now())));
          event(io, { event: "reconnected" });
          return fresh;
        } catch (e) {
          if (io.signal?.aborted) return null;
          failed = e;
        }
      }
    };
    for (;;) {
      if (io.signal?.aborted) break;
      // RightNow says how long to wait before the next read (by who moves the order next): a person still sees a
      // move within a minute. A server that does not say is read every FOLLOW_SLEEP_MS.
      await clock.sleep(typeof pace === "number" ? Math.min(FOLLOW_MAX_MS, Math.max(FOLLOW_MIN_MS, pace * 1000)) : FOLLOW_SLEEP_MS, io.signal);
      if (io.signal?.aborted) break;
      let fresh: RunEvent[];
      try {
        fresh = await readPages(io.signal);
      } catch (e) {
        // A Ctrl-C that lands mid-read cancels that read: it is a stop, never a fault.
        if (io.signal?.aborted) break;
        const back = await reconnect(e);
        if (back === null) break;
        fresh = back;
      }
      lastOk = clock.now();
      sayRestarted();
      for (const e of fresh) say(e);
      // Nothing posts any more: RightNow said so in either word.
      if ((!moreExpected && !more) || pace === null) break;
    }
    if (io.signal?.aborted) {
      following = false;
      return {
        command: "logs",
        data: data(),
        text: `Stopped following. The run keeps going on RightNow.\n${readOnLine(id, next, true)}`,
        next: [followAgain(id, next, true)],
        exit: "stopped",
      };
    }
    following = false;
  }

  // The events are already out, one line each: the text only says what comes next (and when there was nothing to show).
  // A run that posts nothing more, or that RightNow says nothing moves any more (no pace to read on at), points to its
  // result. One that may still post reads on from the cursor, and the step an agent gets is the --after read, which also
  // runs over MCP, where --follow does not.
  const none = shown.length === 0 ? [o.after === null ? "No events yet." : "No new events."] : [];
  if (pollAfterS() === null) {
    const result = nextStep(["run"], { name: "id", value: id });
    return { command: "logs", data: data(), text: [...none, `Next: ${nextLine(result)}`].join("\n"), next: [result] };
  }
  return { command: "logs", data: data(), text: [...none, readOnLine(id, next, moreExpected)].join("\n"), next: [followAgain(id, next, false)] };
}
