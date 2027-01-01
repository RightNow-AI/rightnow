import { bool, KIT_RUN_SELECTION_HINT, num, only, requireRunId, requireRunSelection, RUN_SELECTION_HINT, isRunPart, str, type Parsed } from "../core/args.ts";
import { positional } from "../core/files.ts";
import { blocksRetry, CliError, isRunMismatch, usage } from "../core/errors.ts";
import { LogSignOut } from "../core/human.ts";
import { liveLine, type LiveLine, type LiveTerminal, type Ticker } from "../core/live.ts";
import { readCommand, readPosition, readWorkspaceId, rememberPosition, rememberRead, scopedRead, READ_WORKSPACE_PARAMS } from "../core/read-workspace.ts";
import { event, fitHint, fitsAnswer, nextLine, nextStep, ownLine, personHint, terminalWidth, type Io, type Next, type Result } from "../core/output.ts";
import { personsScreen } from "../core/screen.ts";
import { colourOn, dimLine, marks } from "../core/style.ts";
import { quietKeys } from "../core/yes.ts";
import { answeredNo, askedS, pauseAfter, remainingPause, unreadable4xx, utcTime, waitUntil, watchReads } from "../api/client.ts";
import { monoOf, realClock, span, unnamedPause, type WaitClock } from "../core/clock.ts";
import { authed, clean, current, kitKeySet, type Session } from "../auth/session.ts";
import { LIVE_STAGES, liveNow, readRunLive, runLiveLines, stagePhrase, type RunLive } from "../run-live.ts";
import { workSays, workStep } from "../run-agent.ts";
import { ourEndLines, ourEndWords, readOurEnd } from "../run-look.ts";
import { ownNeverBegan } from "../run-own.ts";
import { beyondWords, readBeyond } from "../run-why.ts";
import { stepSays } from "../run-usual.ts";
import { quietOf, quietSays, readSaid, type RunSaid } from "../run-said.ts";
import type { Command } from "../commands.ts";
import { LOG_CURSOR as CURSOR, logPosition, logPrefix, unavailable, type LogPlace } from "../profiles/run-record.ts";

/**
 * `rightnow logs RUN`: what the run is doing. A person first reads the run as its page shows it (run-live.ts, from one
 * read of its detail), then its log (GET /optimizations/{id}/events, the same pages the run page reads), one line an
 * event: the time, the stage's phrase and the status. The step each event names stays in --json, never on a person's
 * line. Events come oldest first, the cursor `next` chains pages, and `--follow` keeps reading from it while the run may
 * still post. Step names use the same vocabulary as run --watch. An unfamiliar step reads as unknown before search,
 * progress events, JSON or MCP see it. The rest of its event still counts toward the page and its cursor.
 */

/** One event's members. The run reports "box" and the system managing it reports "host". */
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
  /** Of the step target_beyond alone: how long the work of the model alone takes on this GPU, and what the target asks. */
  least_ms?: number;
  target_ms?: number;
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
  /** RightNow holds the order back now. Absent otherwise, and from an older RightNow. */
  held?: true;
  /** What happened last in a run in which RightNow's agent writes the versions (run-said.ts), the newest page's word on the whole run. */
  agent_events?: RunSaid[];
  next: string | null;
  more: boolean;
  /** How long RightNow asks a follower to wait before it reads again, or null when nothing moves any more. Absent when the server does not say. */
  poll_after_s?: number | null;
}

/** A word field of an event: lowercase words with underscores, at most 41 characters. */
const WORD = /^[a-z][a-z0-9_]{0,40}$/;

/** A cursor the CLI hands back out: letters, digits, dots, underscores and dashes, at most 200 characters. */
export { CURSOR };
const LAST = "@last"; // Outside the wire alphabet. Never sent to the API.
type Position = Awaited<ReturnType<typeof logPosition>>;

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
// Leave time in an ordinary MCP call for the workspace check and the events themselves.
const LOCAL_PAUSE_MAX_S = 30;

/** The most events --tail shows, and the most a follow's final document keeps: the last ones read. */
const TAIL_MAX = 1_000;
/** One events request can return at most this many rows. */
export const PAGE_MAX = 200;

/**
 * A follow that lost RightNow tries again after 1 s, then 2, 4 and so on up to a minute between tries, on top of the
 * client's own two quick tries. In a terminal it keeps trying until RightNow answers or the person presses Ctrl-C. In a
 * pipe, under --json or in an agent's shell it gives up this long after the last read that answered. A run --watch
 * keeps the same rule (remote.ts watchRun).
 */
export const RECONNECT_FIRST_MS = 1_000;
export const RECONNECT_MAX_MS = 60_000;

/** A moment as its day and its time to the second: by this computer's clock at a person's own terminal, everywhere else in UTC. */
const dayAndTime = (at: number): string => new Date(personsScreen() ? at - new Date(at).getTimezoneOffset() * 60_000 : at).toISOString();
const clockWords = (ms: number): string => `${dayAndTime(ms).slice(11, 19)}${personsScreen() ? "" : " UTC"}`;

/**
 * The one line a follow says when it lost RightNow: when (`at`, left out where the line already carries its time),
 * and how long it tries (for ever where `endless`, else up to RECONNECT_GIVE_UP_MS). `ctrlC`: what a press does, where
 * that is more than the end of this look (Io.holds).
 */
export const lostLine = (at: number | null, endless: boolean, ctrlC = "Ctrl-C stops following, not the run"): string =>
  `Lost RightNow${at === null ? "" : ` at ${clockWords(at)}`}, trying again${endless ? "" : ` for up to ${RECONNECT_GIVE_UP_MS / 60_000} min`}. ${ctrlC}.`;

/** The one line a follow says once RightNow answers again. */
export const backLine = (at: number | null): string => `Back${at === null ? "" : ` at ${clockWords(at)}`}, following again.`;
export const RECONNECT_GIVE_UP_MS = 600_000;
export const reconnectMs = (n: number): number => Math.min(RECONNECT_MAX_MS, RECONNECT_FIRST_MS * 2 ** (n - 1));

/** A first GET can still be inside the client's own retries. Say so once, without inventing a last success. */
export function openingWatch(io: Io, say = (line: string) => io.err(line), clock = realClock) {
  let away = false;
  const lost = (error?: unknown) => {
    const wait = waitUntil(error, clock.now());
    if (io.signal?.aborted || (away && !wait)) return;
    const line = away ? wait! : "No answer from RightNow yet. Still trying." + (wait ? " " + wait : "");
    const first = !away;
    away = true;
    if (!io.json) say(line);
    event(io, first ? { event: "reconnecting", attempt: 1, say: line } : { event: "waiting", say: line });
  };
  const back = () => {
    if (!away || io.signal?.aborted) return;
    away = false;
    if (!io.json) say("RightNow answers again.");
    event(io, { event: "reconnected" });
  };
  async function read<T>(work: () => Promise<T>): Promise<T> {
    const slow = AbortSignal.timeout(1_500);
    const notice = () => lost();
    slow.addEventListener("abort", notice);
    try { return await work(); }
    finally { slow.removeEventListener("abort", notice); }
  }
  return { read, lost, back };
}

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
  const name = clean(v, 65).trim();
  return name !== "" && name.length <= 64 ? name : null;
}

/** The host can report how an attempt ended without reporting a code. Only
 * its closed words are useful in that case. An event never settles a run. */
function hostFact(value: unknown, a: string, b: string): string | null {
  return value == null ? null : value === a || value === b ? value : "unknown";
}

/** One event read member by member, so a hostile value can only spoil its own member, never the line or the page. */
export function readEvent(e: unknown): RunEvent {
  const o = (e ?? {}) as Record<string, unknown>;
  const tagged = o.code !== undefined && o.code !== null;
  const hostEnd = o.source === "host" && o.step === "host_ended";
  return {
    source: wordOf(o.source),
    seq: numOf(o.seq),
    at_utc: utcTime(o.at_utc),
    stage: wordOf(o.stage),
    step: typeof o.step === "string" && KNOWN_STEPS.has(o.step) ? o.step : "unknown",
    status: wordOf(o.status),
    eta_s: numOf(o.eta_s),
    estimate: flagOf(o.estimate),
    deadline_at: utcTime(o.deadline_at),
    still: flagOf(o.still),
    waited_s: numOf(o.waited_s),
    gpu: gpuOf(o.gpu),
    count: numOf(o.count),
    code: tagged ? wordOf(o.code) : null,
    class: tagged ? wordOf(o.class) : hostEnd ? hostFact(o.class, "machine", "operator") : null,
    action: tagged ? wordOf(o.action) : hostEnd ? hostFact(o.action, "machine_fault", "buyer_stopped") : null,
    kit_sha256: typeof o.kit_sha256 === "string" && HEX64.test(o.kit_sha256) ? o.kit_sha256 : null,
    kit_bytes: numOf(o.kit_bytes),
    ...(o.step === "target_beyond" && readBeyond(o)),
  };
}

/** Both watch and logs can see a restart flag on several consecutive pages.
 * A later page can fill in an unknown attempt number without a second restart. */
export function trackAttempts() {
  let latest: number | null = null, announced: number | null | undefined;
  return ({ attempt, restarted }: Pick<EventsPage, "attempt" | "restarted">) => {
    if (attempt !== null) {
      if (latest !== null && attempt < latest) return "previous";
      latest = attempt;
    }
    if (announced === null && attempt !== null) announced = attempt;
    if (!restarted || (announced !== undefined && (attempt === null || announced === attempt))) return "same";
    announced = attempt;
    return "restart";
  };
}

/** How far a machine's clock may stand behind RightNow's before its time is no time of this run. */
const CLOCK_SLACK_MS = 3_600_000;

/**
 * An event's time, or null where it cannot be this run's: its machine says a time long before one that RightNow's own
 * events (source host) have already named. A wrong clock then puts no line under another day and no hours on a stage.
 * Give it each event once and in the feed's order, hidden ones too.
 */
export function runClock() {
  let host = -Infinity;
  return ({ source, at_utc }: Pick<RunEvent, "source" | "at_utc">): string | null => {
    const at = at_utc === null ? NaN : Date.parse(at_utc);
    if (source === "host" && at > host) host = at;
    return at < host - CLOCK_SLACK_MS ? null : at_utc;
  };
}

export const restartLine = (mark: string, n: number | null) => n === null
  ? `${mark} The run started again.` : `${mark} attempt ${n}: the run started again`;

/** One page read member by member: a page that is not an object reads as an empty one, so a follow never hangs on it. */
export function pageFrom(b: unknown): EventsPage {
  const o = (b ?? {}) as Record<string, unknown>, said = readSaid(o.agent_events);
  return {
    schema: typeof o.schema === "string" ? o.schema.slice(0, 60) : "",
    id: typeof o.id === "string" ? o.id.slice(0, 64) : "",
    order_state: wordOf(o.order_state),
    more_expected: o.more_expected === true,
    attempt: typeof o.attempt === "number" && Number.isSafeInteger(o.attempt) && o.attempt > 0 ? o.attempt : null,
    restarted: o.restarted === true,
    events: Array.isArray(o.events) ? o.events.map(readEvent) : [],
    ...(o.held === true && { held: true as const }),
    ...(said && { agent_events: said }),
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

/** The query string of one read: the cursor when there is one, and the page size, up to 200. */
function eventsQuery(after: string | null, room: number): string {
  const q = new URLSearchParams();
  if (after !== null) q.set("after", after);
  q.set("limit", String(Math.min(PAGE_MAX, room)));
  return q.toString();
}

/**
 * The run as its page shows it, from one read of its detail (its `live` member), or null: a detail that does not answer
 * or names no live view leaves only the log.
 */
async function readDetail(session: Session, id: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  try {
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}/detail`, timeoutMs: 15_000, ...(signal ? { signal } : {}) });
    return r.body ?? null;
  } catch (e) {
    if (isRunMismatch(e)) throw e;
    return null;
  }
}

/**
 * Whether a run or its result is held back for review (the same hold as `rightnow run`), from one
 * read of the run beside its detail: the live view knows no review hold. A read that does not answer counts as held, so
 * the view then names no gain, outputs or result rather than one RightNow may be holding back. remote.ts is loaded here
 * only, when a person reads the view: it imports this file.
 */
async function liveStatus(session: Session, id: string, signal?: AbortSignal) {
  try {
    const { readRun, kitOnHold, liveInLine, matchesLiveState, detailOf, awaitingSettlement, moneyOpen, hideComparison, logEnd, ownLogLine, ourEnd, stepTime, stillWord, waitsFor, machineNeeds } = await import("../remote.ts");
    const d = await readRun(session, id, { timeoutMs: 15_000, ...(signal ? { signal } : {}) });
    // The detail alone brings the amounts, so its reading decides whether they are still open.
    let settling = moneyOpen(d);
    let end: ReturnType<typeof logEnd> = {};
    return { review: kitOnHold(d), settling: () => settling, own: d.runs_on !== undefined, began: ownNeverBegan(d.own_run), still: d.own_run ? stillWord(d) : null, waits: waitsFor(d), needs: machineNeeds(d), lastEvent: d.agent_events?.at(-1), ownLine: ownLogLine, end: () => end, time: (body: Record<string, unknown>) => stepTime(detailOf(d, body)), current: (body: Record<string, unknown>): RunLive | null => {
      // Use the same two reads as run. The last event does not settle the order.
      const read = detailOf(d, body);
      settling = moneyOpen(read);
      const live = liveInLine(read);
      if (!live) return null;
      // Why it ended, as run says it: the live view alone does not name every end.
      if (!hideComparison(read) && !settling) end = logEnd(read);
      if (awaitingSettlement(read) && live.phase === "ended" && (live.result === null || live.result === "gain_confirmed")) {
        // The order is still settling, or its kit is on its way. Only a repeated reading can name a gain, and only final amounts end it.
        return { ...live, ...((settling || hideComparison(read)) && { result: null }), ...(hideComparison(read) && { best: null, target_verdict: null,
          tries: live.tries.map(t => ({ ...t, gain_pct: null })) }) };
      }
      return !hideComparison(read) && matchesLiveState(d, live) ? { ...live, ...(ourEnd(read) && { end_why: ourEnd(read)! }) } : null;
    } };
  } catch (e) {
    if (isRunMismatch(e)) throw e;
    return null;
  }
}

// A page we cannot safely follow is not a connection failure on the first read.
class BadPage extends CliError {}

/**
 * One GET of the run's events. The path carries the query, the way readRun calls its route. A cursor or a limit the
 * server does not take answers 400 invalid_request, and another workspace's run or an unknown one answers 404: the
 * client throws both with their own codes.
 */
async function readPage(session: Session, path: string, room: number, signal?: AbortSignal, check?: () => void): Promise<EventsPage | null> {
  const r = await authed<Record<string, unknown>>(session, {
    method: "GET", path,
    ...(signal ? { signal } : {}),
  }, check);
  // A page without its events is not an empty one. Said at once: a changed shape would never recover.
  if (r.body !== null && !Array.isArray(r.body?.events)) throw new BadPage("server", "RightNow's events could not be read by this CLI.", "network",
    "The run itself goes on. Read its state with rightnow run and the same run ID. If this happens again, update rightnow.");
  // There is no cursor inside a page. Never accept its cursor if any of its events would be lost.
  if (Array.isArray(r.body?.events) && r.body.events.length > room) return null;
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
type LogStage = typeof RUN_STAGES[number];
export const LOG_SOURCES = ["box", "host"] as const;
const knownSource = (s: string) => LOG_SOURCES.some(source => source === s);

function requestedStage(p: Parsed): LogStage | undefined {
  const value = str(p, "stage");
  if (value === undefined) return;
  const stage = RUN_STAGES.find(s => s === value);
  if (!stage) throw usage("--stage must be one of " + RUN_STAGES.join(", ") + ".");
  return stage;
}

const AGO_MS: Readonly<Record<string, number>> = { m: 60_000, h: 3_600_000, d: 86_400_000 };
/** 30m, 2h or 3d is that long before now. It becomes a time once, so every line that goes on from here means the same events. */
function timeTyped(p: Parsed, flag: "since" | "until", now = Date.now()): string | undefined {
  const value = str(p, flag), ago = /^([1-9]\d{0,3})([mhd])$/.exec(value ?? "");
  if (!ago) return value;
  const at = new Date(now - Number(ago[1]) * AGO_MS[ago[2]!]!).toISOString().slice(0, 19) + "Z";
  p.flags.set(flag, at);
  return at;
}

/** The log's wire times are UTC. Accept fractions to millisecond precision on the
 * local limits, without rounding a caller's finer timestamp to another instant. */
function timeLimit(value: string | undefined, flag: "since" | "until"): number | undefined {
  if (value === undefined) return;
  if (value.length > 24 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) ||
      !utcTime(value.slice(0, 19) + "Z")) {
    throw usage("--" + flag + " needs a UTC time such as 2026-01-01T12:00:00Z, or how long ago, such as 30m, 2h or 3d.");
  }
  return Date.parse(value);
}

/** Never pass search text to the service, a command suggestion or a progress event.
 * Match only the checked log words and their displayed equivalents, never GPU names,
 * free text, kit identifiers or arbitrary members from the response. */
function requestedFilter(p: Parsed) {
  const source = str(p, "source");
  if (source !== undefined && !knownSource(source)) throw usage("--source must be " + LOG_SOURCES.join(" or ") + ".");
  const now = Date.now(), since = timeTyped(p, "since", now), until = timeTyped(p, "until", now), search = str(p, "search");
  const start = timeLimit(since, "since"), end = timeLimit(until, "until");
  if (start !== undefined && end !== undefined && start >= end) throw usage("--since must be earlier than --until.");
  if (search !== undefined && (search.length > 64 || !/^[A-Za-z0-9_ ]+$/.test(search) || !/[A-Za-z0-9]/.test(search))) {
    throw usage("--search takes 1 to 64 letters, digits, spaces or underscores. Include a letter or digit.");
  }
  const needle = search?.trim().toLowerCase().replace(/[_ ]+/g, " ") ?? "";
  const match = (s: string | null) => s !== null && asWords(s).toLowerCase().includes(needle);
  const timed = start !== undefined || end !== undefined;
  const inTime = (e: RunEvent) => {
    if (!timed) return true;
    if (e.at_utc === null) return false;
    const ms = Date.parse(e.at_utc);
    return (start === undefined || ms >= start) && (end === undefined || ms < end);
  };
  const matches = (e: RunEvent) => {
    // A new or missing source cannot safely be assigned to either group.
    if (source !== undefined && source !== e.source && knownSource(e.source)) return false;
    if (!inTime(e)) return false;
    return !needle || match(e.stage) || match(stagePhrase(e.stage)) || match(e.step) || match(stepSay(e.step)) ||
      match(workStep(e) && workSays(workStep(e)!)) || match(e.status) || match(e.source) || match(e.code) || match(e.class) || match(e.action);
  };
  return { source, since, until, timed, searching: search !== undefined, inTime, matches };
}

type LogFilter = ReturnType<typeof requestedFilter>;

/** A search stays with the caller. Never generate a broader, executable follow-up. */
function repeatSearch(cursor: string | null, filter: LogFilter | undefined, io?: Io): string {
  // 2h counts from the moment it is typed, so typed again it means another time. The next page needs the one of this page.
  const times = [filter?.since && "--since=" + filter.since, filter?.until && "--until=" + filter.until].filter(Boolean);
  const instruction = ["Repeat the same log search in the original workspace.", ...(cursor ? ["Use this cursor", "--after=" + cursor] : []),
    ...(times.length ? [cursor ? `and ${times.length > 1 ? "these times" : "this time"}` : `Use ${times.length > 1 ? "these times" : "this time"}`, ...times] : [])].join("\n");
  return io?.tty?.out && !io.json ? fitHint(instruction, terminalWidth(io.tty.outColumns)) : instruction;
}

/** The steps a line may name: the run's own closed steps and the run host's, as the server keeps them. */
export const RUN_STEPS = [
  "box_started", "model_checked", "gpu_checked", "run_planned", "stock_measured", "stock_answers_recorded", "kernel_map_read",
  "kernel_candidate_tested", "kernel_candidate_proven", "kernel_measured", "kernel_kept", "kernel_not_kept", "kernel_measure_again",
  "kernel_work_closed", "setup_measured", "setup_kept", "setup_not_kept", "setup_measure_again", "serving_setup_closed", "final_measured",
  "final_confirmed", "final_not_confirmed", "confirming_closed", "sheet_written", "kit_built", "kit_verified", "run_ended",
  "leased", "fetching_weights", "gpu_starting", "gpu_running", "finishing", "host_ended", "target_beyond",
  "working", "judging",
] as const;
const KNOWN_STEPS: ReadonlySet<string> = new Set(RUN_STEPS);

/** What shows that a run came to a result, or that a kit was made of it. A held run's log leaves it out, as `rightnow run` does. */
const RESULT_STEPS: readonly string[] = ["final_confirmed", "final_not_confirmed", "kit_built", "kit_verified"];
const showsResult = (e: RunEvent): boolean => RESULT_STEPS.includes(e.step) || e.kit_sha256 !== null || e.kit_bytes !== null;
const withoutResult = (events: readonly RunEvent[]): RunEvent[] =>
  events.filter(e => !RESULT_STEPS.includes(e.step)).map(e => (showsResult(e) ? { ...e, kit_sha256: null, kit_bytes: null } : e));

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
  return at_utc === null ? "--:--:--" : dayAndTime(Date.parse(at_utc)).slice(11, 19);
}

/**
 * The one header row above a log's lines, on stdout where the times are: it names the zone once, the way runs says
 * Created (UTC). Each head sits over its column: "UTC time" (as wide as HH:MM:SS) over the time, and Stage and Status
 * over theirs. The date is its own line when the day changes.
 */
export const LOG_HEAD = `UTC time  ${"Stage".padEnd(PHRASE_W)}  Status`;
/** The same row for whoever reads it: a person's own terminal shows this computer's clock, and names no zone. */
export const logHead = (): string => (personsScreen() ? LOG_HEAD.replace("UTC time", "Time    ") : LOG_HEAD);
/** Where a line's own words end: the time, the stage and the status. */
const LOG_LINE_W = 12 + PHRASE_W + STATUS_W;

/** The eta part of the line: ~N min left, or null when there is no eta to show. */
function etaText(eta_s: number | null): string | null {
  return eta_s === null ? null : `~${Math.max(0, Math.round(eta_s / 60))} min left`;
}

/** A host event's GPUs, the vendor's word left off: "1x NVIDIA B200" reads "1x B200". */
function gpuText(e: RunEvent): string | null {
  return e.gpu !== null && e.count !== null ? `${e.count}x ${e.gpu.replace(/^NVIDIA /, "")}` : null;
}

/** Name a cause only when the event's own fields agree. */
function hostReason(e: RunEvent): string | null {
  if (e.source !== "host" || e.step !== "host_ended") return null;
  if (e.status === "failed" && e.class === "machine" && e.action === "machine_fault") return "machine fault";
  if (e.status === "stopped" && e.class === "operator" && e.action === "buyer_stopped") return "buyer stopped";
  return null;
}

/**
 * The human line for one event: its UTC time, then the stage's phrase (queued reads "Waiting for a GPU", kernel work
 * "Optimizing") and the status as words in columns, then the eta and a host event's GPUs. The event's step is never on
 * it: a step is the run's own word, kept in --json. A line of a new UTC day keeps its columns under the header's: the
 * day is said on its own line before it (dayLine, followLogs says it). A target far below what the GPU can do, and which
 * of its two steps our agent began, are said under their line, in the run page's words.
 */
export function eventLine(e: RunEvent): string {
  const rest = [etaText(e.eta_s), gpuText(e), hostReason(e)].filter((x): x is string => x !== null).join(", ");
  const line = `${clockTime(e.at_utc)}  ${phraseOf(e.stage).padEnd(PHRASE_W)}  ${asWords(e.status).padEnd(STATUS_W)}  ${rest}`.trimEnd();
  const work = workStep(e), under = e.step === "target_beyond" ? beyondWords(e.least_ms, false) : work ? workSays(work) : null;
  return under === null ? line : `${line}\n          ${under}`;
}

/** The line that names a new day above the first line of that day, and nothing else: MM-DD, by the clock of the lines under it. */
export function dayLine(at_utc: string): string {
  return dayAndTime(Date.parse(at_utc)).slice(5, 10);
}

/**
 * A failure a follow waits out: RightNow not reached, RightNow busy, answering 5xx or 408 or an answer that is not
 * JSON, or RightNow asking this machine to wait. Never a sign-in, a run that is not there, a refusal, any other 4xx, a
 * proxy's or a firewall's refusal or an outdated CLI: those end the follow at once (resumable below says with which step).
 */
export function passing(e: unknown): boolean {
  if (!(e instanceof CliError) || e.exit !== "network" || blocksRetry(e)) return false;
  return ((e.code === "network" || e.code === "server") && !unreadable4xx(e)) || e.code === "rate_limited";
}

/** How a call that cannot follow reads on: once, then again from its cursor at RightNow's pace, never at once. */
const OVER_MCP = "Over MCP, read once. Stop if data.poll_after_s is null. Otherwise wait that many seconds and read the same run and workspace. If present, set after to data.next without changing it.";

/** The follow param, marked mcp: false the way deploy's start flag is: a tool call that never returns would hang an agent. */
const FOLLOW_PARAM = {
  name: "follow",
  type: "boolean" as const,
  mcp: false as const,
  description:
    `Keep reading while the run may still post: new events appear as they are posted. Stops with Ctrl-C (the run goes on). ${OVER_MCP}`,
};

export function logsStep(id: string, follow: boolean, tail?: number | null, after?: string | null, stage?: LogStage, filter?: LogFilter,
  page: { limit?: number; pause?: number } = {}): Next {
  const step = nextStep(["logs"], { name: "id", value: id }, {
    follow: follow || undefined, tail: tail ?? undefined, limit: page.limit, after: after ?? undefined, stage,
    source: filter?.source, since: filter?.since, until: filter?.until, "poll-after": page.pause,
  });
  if (follow) step.tool = null;
  return step;
}

/** The events of a first read that names no number. */
const FIRST_TAIL = 100;
/** The newest events that fit into an agent's output, and each one that says a reason, an action, a deadline, a kit, a target or anything but plain progress, however old it is. `seq` shows where some are left out. */
function newestThatFit(answer: Result, id: string): Result {
  if (fitsAnswer(answer)) return answer;
  const data = answer.data as { events: RunEvent[]; left_out: number }, plain = (e: RunEvent): boolean => ["started", "done"].includes(e.status) && ![e.code, e.action, e.class, e.deadline_at, e.kit_sha256, e.least_ms, e.target_ms].some(v => v != null);
  const more_command = ownLine(...logsStep(id, false, FIRST_TAIL).argv.slice(1));
  const cut = (most: number): Result => {
    const events = data.events.filter((e, i) => !plain(e) || i >= data.events.length - most);
    return { ...answer, data: { ...data, events, left_out: data.left_out + data.events.length - events.length, more_command } };
  };
  let most = data.events.length - 1;
  while (most > 1 && !fitsAnswer(cut(most))) most--;
  return cut(Math.max(1, most));
}

/** One reader for terminal logs and MCP. Filters apply locally to the selected window. */
export const LOGS_COMMAND: Command = {
  words: ["logs"],
  summary: "Show run progress and events. A person first reads it as its run page shows it. See current work, kept and dropped attempts, best versus stock and cost. Then read each event's stage, status and time left. --json and MCP return the log's events alone, each with its step. With filters, data.filtered_failures counts hidden failures in this window. Check the run for its outcome. Reads only.",
  params: [
    { name: "id", type: "string", positional: true, required: true, description: "Use data.items[].id from rightnow runs --json, its first 8 characters or last for newest." },
    ...READ_WORKSPACE_PARAMS,
    FOLLOW_PARAM,
    { name: "poll-after", type: "number", generated: true, numeric: { minimum: AGENT_PACE_MIN_S, maximum: LOCAL_PAUSE_MAX_S },
      description: "Wait locally 1 to 30 seconds for one read. Use the previous data.poll_after_s once. Keep --workspace-id, cursor and filters. Wait longer outside the CLI. Omit --follow." },
    { name: "stage", type: "string", enum: RUN_STAGES, description: "Filter locally after --tail or --limit. Keep failures, skips, coded events and unknown stages or statuses. Keep the stage on each read. The cursor covers every event. See data.stage_filter and data.filtered_out for the stage and hidden count." },
    { name: "source", type: "string", enum: LOG_SOURCES, description: "Use box for the run or host for setup and delivery. Filter locally after --tail or --limit. Unknown sources stay. Other failures can be hidden. The cursor covers every event. Keep the same source." },
    { name: "since", type: "string", description: "Include events from a UTC time (2026-01-01T12:00:00Z) or duration ago (30m, 2h, 3d). Filter locally before tail. Up to three fractional digits. data.missing_time counts invalid times." },
    { name: "until", type: "string", description: "Keep events before a UTC time (2026-01-01T13:00:00Z) or duration ago (30m, 2h, 3d). A time range without tail reads up to 1000 events in range or 1000 pages. If data.more, continue with data.next. Follow continues." },
    { name: "search", type: "string", description: "Search locally after --tail or --limit, ignoring case. Use up to 64 ASCII letters, digits, spaces or underscores. Matches stage, step, status, source, code, class or action. Can hide failures. Responses omit search text. Keep the same arguments, using data.since_utc and data.until_utc for times. Wait data.poll_after_s seconds, then set after to data.next." },
    { name: "tail", type: "number", numeric: { integer: true, minimum: 1, maximum: TAIL_MAX }, description: "Show the last N events in the time range, 1 to 1000. Without a time range the initial view defaults to 100. A follow reads all new events. data.left_out counts earlier events omitted from the first read." },
    { name: "limit", type: "number", numeric: { integer: true, minimum: 1, maximum: PAGE_MAX }, description: "Read one page, 1 to 200 events before filters, from the latest attempt's start or after the cursor. Omit --tail and --follow. If data.more is true, keep the limit. Wait data.poll_after_s seconds before using data.next." },
    { name: "after", type: "string", description: "Use data.next after waiting data.poll_after_s seconds. Without --tail or --limit, read up to 1000 consecutive events. With --follow, --after=@last continues from the place saved on this computer for this run, workspace, sign-in and filters. An unconfirmed event can repeat. Check its source and seq." },
  ],
  booleans: ["follow"],
  short: { f: "follow", n: "tail" },
  readOnly: true,
  run: readCommand(async (p: Parsed, io: Io): Promise<Result> => {
    only(p, ["follow", "tail", "limit", "after", "poll-after", "stage", "source", "since", "until", "search", "workspace", "workspace-id"]);
    const typed = positional(p, 1, "run id");
    const hint = kitKeySet(process.env) ? KIT_RUN_SELECTION_HINT : undefined;
    requireRunSelection(typed, hint);
    // A key for a server lists no runs, so there the whole ID is needed.
    const short = hint === undefined && isRunPart(typed);
    if (!short) requireRunId(typed, hint ?? (scopedRead() ? RUN_SELECTION_HINT : "Find it with: rightnow runs --json"));
    const stage = requestedStage(p);
    const filter = requestedFilter(p);
    const tail = num(p, "tail", 1, TAIL_MAX);
    if (tail !== undefined && !Number.isInteger(tail)) throw usage("--tail takes a whole number from 1 to 1000.");
    const after = str(p, "after");
    const follow = bool(p, "follow");
    if (after === LAST && !follow) throw usage("Use --after=@last with --follow.");
    if (after !== undefined && after !== LAST && !CURSOR.test(after)) {
      throw usage("--after takes the cursor an earlier rightnow logs gave back.", "Use data.next from the last read, or run without --after for the latest events.");
    }
    rememberPosition(after === LAST ? null : after ?? null);
    const limit = num(p, "limit", 1, PAGE_MAX);
    if (limit !== undefined) {
      if (!Number.isInteger(limit)) throw usage("--limit takes a whole number from 1 to 200.");
      if (tail !== undefined || follow) throw usage("Use --limit without --tail or --follow.", "Read one page with --limit, then continue with --after.");
    }
    const pause = num(p, "poll-after", AGENT_PACE_MIN_S, LOCAL_PAUSE_MAX_S);
    if (pause !== undefined) {
      if (follow) throw usage("Use --poll-after for one read or --follow for continuous updates.");
      if (!p.flags.has("workspace-id")) throw usage("--poll-after needs the original --workspace-id.");
      if (io.waitCapS !== undefined && pause + 1 > io.waitCapS) {
        throw usage("The pause leaves too little time for this read.", "Wait the full interval outside this call. Keep the original workspace, run and cursor.");
      }
    }
    const now = monoOf(realClock);
    const endBy = io.waitCapS === undefined ? undefined : now() + io.waitCapS * 1000;
    let id = typed;
    const remember = (delay?: number) => filter.searching ? undefined
      : rememberRead(() => logsStep(id, follow, tail, after, stage, filter, { limit, pause: delay }), nextLine);
    try {
      if (short) id = await (await import("../remote.ts")).wholeRunId(typed, io, false, follow,
        endBy === undefined ? undefined : { end: endBy, again: remember(pause) });
      remember(pause);
      // Delay before sign-in so the workspace is checked at read time. No timer or search term survives this call.
      if (pause !== undefined) {
        const due = now() + pause * 1000;
        const wake = Math.min(due, endBy ?? Infinity);
        if (!io.json && io.tty?.err) io.err(`Reading in ${pause} s. Ctrl-C cancels this read.`);
        for (let left = wake - now(); left > 0 && !io.signal?.aborted; left = wake - now()) {
          await realClock.sleep(Math.ceil(left), io.signal);
        }
        io.signal?.throwIfAborted();
        // A retry after the pause has already waited. A later page sets its own pace.
        if (now() >= due) remember();
        if (endBy !== undefined && now() >= endBy) {
          throw new CliError("network", "The pause used the remaining time. No log request was sent.", "network", "Resume the same log read.");
        }
      }
      const session = await current();
      const filters = [stage, filter.source, filter.since, filter.until, str(p, "search")].map(value => value ?? "");
      const position = follow ? await logPosition(session, id, io.signal, filters.some(Boolean) ? filters : []).catch(() => { placeNotice(io); return undefined; }) : undefined;
      const saved = after === LAST ? position?.saved : undefined;
      if (after === LAST && !saved) throw unavailable("No saved log position for this run, sign-in and filters. Use your last cursor or read again without --after.");
      if (saved) rememberPosition(saved.after);
      else if (position?.saved && !after && personsScreen()) io.err("To pick up where you left off, add --after=@last");
      const answer = await followLogs({ session, id, io, follow, tail: saved ? null : tail ?? null, limit,
        after: saved ? saved.after : after ?? null, stage, filter, endBy, position, prefix: saved?.prefix });
      // A window, a filter or a cursor that somebody named stays exactly that.
      return io.json && !follow && tail === undefined && limit === undefined && after === undefined && !stage && !filter.source && !filter.timed && !filter.searching ? newestThatFit(answer, id) : answer;
    } catch (e) {
      // The shared early-retry handler needs a replayable command. For a search,
      // keep the position instead, with no unfiltered call or saved search text.
      if (!filter.searching) {
        if (e instanceof CliError && e.exit === "network" && blocksRetry(e) && !io.signal?.aborted) {
          throw stoppedRead(e, id, readPosition() ?? null, false);
        }
        throw e;
      }
      if (isRunMismatch(e)) throw e;
      const next = readPosition() ?? null;
      if (io.signal?.aborted) return { command: "logs", exit: "stopped", text: "Stopped reading. No stop request was sent.\n" + repeatSearch(next, filter, io),
        data: { run: id, stopped: true, following: false, search_applied: true, next } };
      if (!(e instanceof CliError) || e.exit !== "network") throw e;
      throw searchError(e, id, next, filter);
    }
  }),
};

function placeNotice(io: Io, say = "Could not save the log position. Keep the last cursor or read the log again.") {
  if (!io.json) io.err(say);
  event(io, { event: "log_position", say });
}

function stoppedRead(e: CliError, id: string, cursor: string | null, searching: boolean): CliError {
  const data = { ...e.data, run: id, next: cursor, ...(searching && { search_applied: true }) };
  return Object.assign(new CliError(e.code, e.message, e.exit, e.hint, { data, human: e.human, retry: false }),
    { person: personHint(e, "logs") });
}

function searchError(e: CliError, id: string, cursor: string | null, filter: LogFilter): CliError {
  if (blocksRetry(e)) return stoppedRead(e, id, cursor, true);
  const seconds = e.data?.retry_after_s;
  const wait = typeof seconds === "number" && (e.code === "rate_limited" || e.code === "server")
    ? `Wait ${seconds} s before retrying. ${waitUntil(e) ?? ""}`.trim() : undefined;
  const data = { ...e.data, run: id, next: cursor, search_applied: true };
  const hint = [wait ?? e.hint, repeatSearch(cursor, filter)].filter(Boolean).join("\n");
  return new CliError(e.code, e.message, e.exit, hint, { data, human: e.human });
}

/**
 * The body of `rightnow logs`, and the tests' way in. It reads pages of 200 until the page says `more` is false, shows
 * the last `tail` events read, and with --follow keeps reading from `next` while `more_expected` is true, showing only
 * the new events of each round. Stopped from outside (Ctrl-C, an MCP cancel), it hands the cursor back out with the
 * resume line, the way a run --watch does.
 */
interface LogRead {
  session: Session;
  id: string;
  io: Io;
  follow: boolean;
  tail: number | null;
  limit?: number;
  after: string | null;
  position?: Position;
  prefix?: string | null;
  stage?: LogStage;
  filter?: LogFilter;
  clock?: WaitClock;
  endBy?: number;
  // For the line that moves.
  env?: Record<string, string | undefined>;
  platform?: string;
  term?: LiveTerminal;
  ticker?: Ticker;
}

export async function followLogs(o: LogRead): Promise<Result> {
  // A person who follows at their own terminal sees one line under the log that moves, as run --watch has it. No key breaks it.
  const moving = o.follow && personsScreen() ? liveLine(o.io, { env: o.env, platform: o.platform, term: o.term, ticker: o.ticker }) : undefined;
  if (!moving?.on) return watchReads(o.follow, () => readLog(o), o.clock);
  const keys = quietKeys();
  try {
    return await watchReads(true, () => readLog(o, moving), o.clock);
  } finally {
    moving.stop();
    keys();
  }
}

async function readLog(o: LogRead, moving?: LiveLine): Promise<Result> {
  const { io, id, session, stage, filter } = o;
  const searching = filter?.searching, filtered = filter?.source !== undefined || filter?.timed || searching;
  // Keep raw pages and tail positions intact. Time and search are strict.
  // Inside that selection, stage hides only routine progress in a known stage.
  const visible = (e: RunEvent) => (!filter || filter.matches(e)) && (!stage || e.stage === stage || e.code !== null ||
    (e.status !== "started" && e.status !== "done") || stagePhrase(e.stage) === null);
  const clock = o.clock ?? realClock;
  const range = filter?.timed && o.limit === undefined;
  const catchUp = !range && !o.follow && o.after !== null && o.tail === null;
  const tail = o.tail ?? (range || o.follow || catchUp || o.limit !== undefined ? null : FIRST_TAIL);
  let outside = 0, outsideFailed = 0, missingTime = 0;
  let leftOut = 0;
  // Over MCP, --follow is refused before anything is read: a tool call that never returns would hang the agent.
  if (o.follow && io.waitCapS !== undefined) {
    throw usage("--follow is not read over MCP.", OVER_MCP);
  }
  // The cursor is opaque and checked wherever it comes in: a value outside its shape is refused before any read.
  if (o.after !== null && !CURSOR.test(o.after)) {
    throw usage("--after takes the cursor an earlier rightnow logs gave back.", "Use data.next from the last read, or run without --after for the latest events.");
  }
  // Keep the instruction on stderr so a pipe or a file gets only the events.
  if (!io.json && o.follow) io.err(fitHint(`Following ${id}. Ctrl-C stops following, not the run.`, 80));

  const stream = o.follow ? (!io.json && io.logPage) || (o.position && io.logRecord) : undefined;
  let recorder = stream && o.position;
  let partial = !!o.prefix, pipeEnded = false;
  const places = new WeakMap<RunEvent, LogPlace>();
  const save = async (place: LogPlace) => {
    if (!recorder || pipeEnded || io.signal?.aborted) return;
    try {
      await recorder.save(place);
      if (!io.signal?.aborted) partial = !!place.prefix;
    } catch { recorder = undefined; if (!io.signal?.aborted) placeNotice(io); }
  };
  const pending: string[] = [];
  const out = (line: string) => { moving?.clear(); if (stream) pending.push(line); else io.out(line); };
  const flush = async () => {
    if (!stream || !pending.length) return;
    pipeEnded = io.signal?.aborted === true || !await stream(pending.join("\n")) || !!io.signal?.aborted;
    pending.length = 0;
  };
  const streamCursors = new Set<string | null>();
  let immediate = false;

  const original = session.creds;
  let reading = "";
  let delivered: string | null = null;
  let cursor = o.after;
  let attempt: number | null = null;
  let newestAttempt = 0;
  let restarted = false;
  const track = trackAttempts();
  let restarts: { at: number; attempt: number | null }[] = [];
  let orderState = "";
  // Held is what the last page says. That a result was reached stays true for the whole read.
  let held = false, resulted = false;
  let moreExpected = false;
  let next = o.after;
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
  const endBy = o.endBy ?? (io.waitCapS === undefined ? null : mono() + io.waitCapS * 1000);
  let lastOk = clock.now(), lastOkTick = mono();
  const opening = o.follow ? openingWatch(io, undefined, clock) : undefined;

  // One round: pages of 200 until `more` is false, keeping only the last tail events. Events are never shown twice:
  // each round starts at the cursor the last one ended on. A nonempty live page must advance.
  // An empty poll may keep the cursor. A final page needs no continuation. Checked writers
  // commit after delivery. Other readers commit a complete round.
  const readPages = async (signal?: AbortSignal, initial = false): Promise<RunEvent[]> => {
    let count = 0;
    const selectTime = initial && range && (!o.follow || tail !== null) ? filter?.inTime : undefined;
    const bounded = !!selectTime && tail === null;
    let hidden = 0, failed = 0, missing = 0;
    const fresh: RunEvent[] = [];
    let at = cursor;
    let roundAttempt = newestAttempt;
    const pagesSeen: { at: number; attempt: number | null; restarted: boolean; next: string | null }[] = [];
    let last: EventsPage | undefined;
    let ends = at;
    let left = false;
    // An explicit initial tail needs the end of the backlog, retaining only N rows.
    const streamPages = !!stream && (!initial || tail === null);
    // A page pointing back to any cursor already sent would read the same events indefinitely.
    const sentHere = new Set<string | null>();
    for (let pages = 1; ; pages++) {
      const sent = at;
      sentHere.add(sent);
      // --limit asks the service for one page. A search never changes the query or cursor.
      const room = o.limit ?? (catchUp ? TAIL_MAX - count : Infinity);
      reading = `/optimizations/${id}/events?${eventsQuery(at, room)}`;
      const get = () => readPage(session, reading, room, signal, o.position?.check);
      const page = await (initial && opening ? opening.read(get) : get());
      if (o.follow && signal?.aborted) throw new DOMException("Stopped following.", "AbortError");
      if (page === null) {
        // A server ignoring the smaller final limit can retry that entire page in the next call.
        if (!last) throw new BadPage("server", o.limit === undefined ? "The first log page exceeded 1000 events." : "The log page exceeded the requested limit.", "network",
          "No events were skipped. Repeat the same read later with the original cursor.", { data: { run: id, next: cursor } });
        left = true;
        break;
      }
      // A nonempty live page with no usable next cursor would be printed
      // again on every poll. Retry from the last delivered page instead.
      const stalled = (page.next === null || page.next === sent) &&
        (((o.limit !== undefined || (range && !o.follow)) && page.more) ||
         (page.events.length > 0 && (page.more || (page.more_expected && page.poll_after_s !== null))));
      if (stalled || (page.attempt !== null && page.attempt < roundAttempt)) {
        const resume = initial && !searching ? logsStep(id, o.follow, o.tail, cursor, stage, filter, { limit: o.limit }) : null;
        const message = stalled ? "The log returned events without advancing its cursor." : "A log page belongs to an earlier attempt.";
        throw new BadPage("server", message, "network",
          "Read the same run again from the last confirmed cursor." + (resume ? "\n" + nextLine(resume) : ""),
          { data: { run: id, next: cursor }, ...(resume && { next: [resume] }) });
      }
      // The wire cursor goes forward only. Keep whole pages within the window, without sending its times or search.
      let rows = page.held ? withoutResult(page.events) : page.events;
      if (recorder || (initial && o.prefix)) {
        // A cursor covers a whole page. Within it match every delivered ID in order, never a bare sequence number.
        const wanted = initial && pages === 1 ? o.prefix : null;
        let prefix: string | null = null, skip = 0;
        if (page.id === id && page.attempt !== null) for (const [i, row] of rows.entries()) {
          if (row.seq === null || !Number.isSafeInteger(row.seq) || row.source === "unknown") break;
          prefix = logPrefix(prefix, page.attempt, row.source, row.seq);
          if (wanted === prefix) skip = i + 1;
          places.set(row, { after: sent, prefix });
        }
        if (wanted && !skip) placeNotice(io, "The saved events changed. Reading this page again.");
        if (skip) rows = rows.slice(skip);
        if (page.id === id && rows.length && page.next && page.next !== sent) {
          places.set(rows[rows.length - 1]!, { after: page.next, prefix: null });
        }
      }
      const events = selectTime ? rows.filter(selectTime) : rows;
      if (bounded && count + events.length > TAIL_MAX) {
        if (!last) throw new BadPage("server", "The first log page exceeded 1000 events.", "network",
          "Read a smaller page with --limit and the same filters.", { data: { run: id, next: cursor } });
        left = true;
        break;
      }
      if (selectTime) for (const row of rows) {
        if (selectTime(row)) continue;
        hidden++;
        if (row.status === "failed") failed++;
        if (row.at_utc === null) missing++;
      }
      if (page.attempt !== null) roundAttempt = page.attempt;
      pagesSeen.push({ at: count, attempt: page.attempt, restarted: page.restarted, next: page.next });
      // Every check of the page and its cursor reads it whole, so nothing waits for an event that is left out.
      resulted ||= page.events.some(showsResult);
      count += events.length;
      last = page;
      ends = page.next ?? sent;
      // A single read shows only its last `tail` events: it keeps no more than that while it reads.
      append(fresh, events, !o.follow || (initial && stream) ? tail : null);
      // A page that says more and names a cursor this round already sent would read the same pages again. It is checked
      // before any end of the round, a page with no event included: ending there would start the next read at that old
      // cursor, and show its events twice.
      if (page.more && page.next !== null && page.next !== sent && (sentHere.has(page.next) || streamCursors.has(page.next))) {
        throw new BadPage("server", "RightNow's log pages pointed back to a page already read, so the read stopped.", "network", "Wait a minute, then run the same command again.");
      }
      // The limit applies to one complete page, even if the service returns fewer than requested.
      if (o.limit !== undefined) {
        at = ends;
        left = page.more;
        break;
      }
      // The cursor moves to `next` even when the page ends here, so a follow round reads on from where this one ended.
      if (!page.more || page.next === null || page.next === sent || page.events.length === 0) {
        at = ends;
        break;
      }
      at = page.next;
      // A round reads at most PAGES_PER_ROUND pages, and over MCP only until the call's time is up: the rest is read on
      // from here, by the next round or the --after read.
      // After a numbered attempt, hold unnumbered pages for the next attempt check.
      // If it goes backwards, retry from the last page actually delivered.
      const ready = streamPages && (page.attempt !== null || roundAttempt === 0);
      if (ready || ((bounded || catchUp) && count >= TAIL_MAX) || pages >= PAGES_PER_ROUND || (endBy !== null && mono() >= endBy)) {
        ends = at;
        left = true;
        break;
      }
    }
    // Commit notices with their pages. Retrying an incomplete round cannot
    // consume a notice, and a second restart belongs above its own events.
    restarts = pagesSeen.filter(page => track(page) === "restart");
    if (selectTime) {
      outside = hidden;
      outsideFailed = failed;
      missingTime = missing;
    }
    if (stream) {
      if (initial) opening?.back();
      const omitted = initial ? count - fresh.length : 0;
      if (omitted && !io.json) sayOmitted(fresh.length, omitted);
      // A run can omit its attempt number for many pages. Validate them
      // together, then render and acknowledge one page at a time.
      if (streamPages && pagesSeen.length > 1) {
        const notices = new Set(restarts);
        for (let i = 0; i < pagesSeen.length; i++) {
          const part = pagesSeen[i]!;
          await sayRound(fresh.slice(part.at, pagesSeen[i + 1]?.at), part.at, notices.has(part) ? [part] : []);
          await flush();
          if (pipeEnded) {
            append(shown, fresh.slice(Math.max(0, part.at - keep), part.at), keep);
            return [];
          }
          if (i + 1 < pagesSeen.length) {
            cursor = next = part.next;
            rememberPosition(next);
          }
        }
      } else {
        await sayRound(fresh, omitted);
        await flush();
        if (pipeEnded) return [];
      }
      if (last.id === id && last.next && last.next !== cursor) await save({ after: last.next, prefix: null });
      immediate = streamPages && left && streamCursors.size + sentHere.size < PAGES_PER_ROUND;
      if (immediate) for (const sent of sentHere) streamCursors.add(sent);
      else streamCursors.clear();
    }
    newestAttempt = roundAttempt;
    attempt = last.attempt;
    restarted = restarted || restarts.length > 0;
    orderState = last.order_state;
    held = last.held === true;
    moreExpected = last.more_expected;
    next = ends;
    more = last.more;
    // A page that says more carries RightNow's pace 0 (read on at once). A round that ends at one with no event declined
    // that read, so the next read waits the follow's own pace at least, never the 1 s floor.
    pace = last.more && last.events.length === 0 && typeof last.poll_after_s === "number" ? Math.max(last.poll_after_s, FOLLOW_SLEEP_MS / 1000) : last.poll_after_s;
    pagesLeft = left || (!!range && !o.follow && more);
    cursor = at;
    // A completed round must supply its own cursor. An empty poll with no
    // advancement may keep the previous one, never promote the input cursor.
    if (count || next !== delivered) delivered = last.id === id && last.next !== o.after ? last.next : null;
    rememberPosition(next);
    append(shown, fresh, keep);
    // The document can roll over during a follow. Events already emitted were never omitted.
    if (initial && tail !== null) leftOut = count - shown.length;
    // A follow can have read some of it before the hold: its last document does not say it again.
    if (held) shown.splice(0, shown.length, ...withoutResult(shown));
    return fresh;
  };

  /**
   * How long an agent waits before it reads on with --after (data.poll_after_s): at once (1 s) while pages wait to be
   * read, else RightNow's pace kept between 1 s and 5 minutes, or the follow's own when RightNow does not say. Null when
   * the log posts nothing more, or RightNow says nothing moves any more: next is then the run's result.
   */
  const pollAfterS = (): number | null => {
    if (pagesLeft) return o.limit === undefined ? AGENT_PACE_MIN_S : Math.max(AGENT_PACE_MIN_S, pace ?? 0);
    if ((!moreExpected && !more) || pace === null) return null;
    if (pace === undefined) return FOLLOW_SLEEP_MS / 1000;
    return Math.min(AGENT_PACE_MAX_S, Math.max(AGENT_PACE_MIN_S, pace));
  };

  // A person reads the run as its page shows it first, from one read of its detail: what it does now, its tries, the best
  // beside stock and the money. --json and MCP keep the log alone, and a detail that does not answer leaves the log. A
  // result held back for review (or a run read that does not answer) names no gain, outputs or result, as `rightnow run`.
  let liveSaid = false;
  // What the line that moves says: where a run stands that does not work yet, else the stage of the last line. Its time counts
  // from RightNow's own last word, and from each new line after that.
  let standing = "Waiting for the first line", stands = false, movedAt = mono(), retryAt: number | null = null;
  if (!io.json && !io.signal?.aborted) {
    const overview = () => Promise.all([readDetail(session, id, io.signal), liveStatus(session, id, io.signal)]);
    const [detail, status] = await (opening ? opening.read(overview) : overview());
    const live = !detail ? null : status ? status.current(detail) : readRunLive(detail.live, id);
    if (live !== null) {
      const current = !status && live.phase === "ended" ? { ...live, money: null } : live;
      // Whose act the end was, and why, stand before the run's other lines, as in its own block.
      const ours = status && !status.review ? readOurEnd(current.end_why) : null, time = status?.time(detail!), heardAt = Date.parse(shown.at(-1)?.at_utc ?? "");
      if (ours) for (const line of ourEndLines(ours, status?.began)) out(fitHint(`  ${line}`, 80));
      for (const line of runLiveLines(current, { snapshot: o.follow, review: status?.review ?? true, settling: status?.settling() === true, still: status?.still ?? null, lastEvent: status?.lastEvent, heardAt, now: clock.now(), ...(time && { stepTime: stepSays(time) }),
        ...(ours ? { specificFailure: true, agentEnd: ourEndWords(ours, status?.began) } : status?.end()) })) out(status?.own ? status.ownLine(line, status.end().agentEnd?.line) : line);
      // Its own machine does not answer: since when, and what helps there, as the run itself says it.
      if (live.phase !== "ended") for (const line of status?.needs ?? []) out(line);
      await flush();
      liveSaid = true;
      const said = Date.parse(live.updated_at ?? live.started_at ?? "");
      if (Number.isFinite(said)) movedAt -= Math.max(0, clock.now() - said);
      stands = !!status?.still || live.phase === "waiting";
      const quiet = status && !status.review ? quietSays(quietOf(live, [status.lastEvent?.at, heardAt], clock.now()), clock.now()) : null;
      standing = (status?.still || quiet || liveNow(live) || standing).split(".")[0]!;
    } else if (status && (status.needs.length > 0 || (status.waits.length > 0 && shown.length === 0))) {
      // Without a view of the run the log says what the run waits for: before the first line, and while its own machine does not answer.
      const waits = status.waits.length > 0 ? status.waits : status.needs;
      for (const line of waits) out(line);
      await flush();
      stands = true;
      standing = waits[0]!.trim().split(".")[0]!;
    }
  }
  const waiting = (frame: string): string => {
    if (retryAt !== null) return retryAt > mono() ? `${frame} Retry in ${span(Math.ceil((retryAt - mono()) / 1_000))}` : `${frame} Waiting to reconnect`;
    const still = Math.max(0, Math.round((mono() - movedAt) / 1_000));
    return `${frame} ${standing}  ${!stands && still >= 60 ? "no change for " : ""}${span(still)}`;
  };

  // A person reads the zone once, in a header row above the first event line, and the date on its own line before the
  // first line and whenever its UTC day is not the day of the line before it. The JSON keeps at_utc as it is.
  let headed = false;
  let lastDay: string | null = null;
  const timed = runClock();
  // Equal lines one after the other are one line for a person, with how many there were. Anything else reads each of them.
  let same: { line: string; words: string; times: number; last: string } | null = null;
  const saySame = (): void => {
    if (same === null) return;
    const { line, times, last } = same;
    same = null;
    // What stands under a line is told once with it.
    const [first, ...under] = line.split("\n");
    out(times === 1 ? line : [`${first!.padEnd(LOG_LINE_W)}  ${times} times${last === line.slice(0, last.length) ? "" : `, until ${last}`}`, ...under].join("\n"));
  };
  const sayLine = (line: string, dated: boolean): void => {
    if (!personsScreen()) return out(line);
    same = { line, words: `${dated}${line.slice(8)}`, times: 1, last: line.slice(0, 8) };
  };
  const say = (e: RunEvent, at: string | null): void => {
    if (following) {
      movedAt = mono();
      stands = false;
    }
    const work = workStep(e);
    if (!stands) standing = work ? workSays(work).split(".")[0]! : stagePhrase(e.stage) ?? "Waiting for the next line";
    if (!io.json) {
      if (!headed) {
        // One empty line between the run's view and its log.
        if (liveSaid) out("");
        out(logHead());
      }
      headed = true;
      const day = at === null ? null : dayAndTime(Date.parse(at)).slice(0, 10), nextDay = day !== null && day !== lastDay;
      const line = eventLine({ ...e, at_utc: at }) + (filter?.source && !knownSource(e.source) ? "  (unknown source)" : "") +
        (o.position && e.seq !== null ? `  ${e.source} #${e.seq}` : "");
      if (same !== null && !nextDay && same.words === `${day !== null}${line.slice(8)}`) {
        same.times++;
        same.last = line.slice(0, 8);
      } else {
        saySame();
        if (nextDay) out(dimLine(dayLine(at!), colourOn(io.tty?.out === true)));
        sayLine(line, day !== null);
      }
      if (day !== null) lastDay = day;
    }
    // Only a follow says each event as it comes: a single read hands every event back once, in data.events.
    // A caller following stderr may never read the final data.events array.
    if (o.follow) event(io, { event: "run_log", ...e, ...(e.gpu ? { untrusted: ["gpu"] } : {}) }, stream ? out : undefined);
  };

  const counts = (line: string) => out((stage || filtered) && io.tty?.out ? fitHint(line, terminalWidth(io.tty.outColumns)) : line);
  const sayOmitted = (size: number, count: number) => counts(`${stage || filtered ? "Read" : "Showing"} the last ${size} event${size === 1 ? "" : "s"}. Omitted ${count} earlier event${count === 1 ? "" : "s"}.`);
  const sayRound = async (items: readonly RunEvent[], omitted = 0, notices = restarts) => {
    let index = 0, hidden = following ? 0 : outside, hiddenFailure = !following && outsideFailed > 0;
    const show = async (e: RunEvent) => {
      const at = timed(e);
      if (visible(e)) {
        say(e, at);
        const place = recorder && places.get(e);
        if (place) {
          saySame();
          await flush();
          await save(place);
        }
        return;
      }
      if (following) movedAt = mono();
      hidden++;
      if (e.status === "failed") hiddenFailure = true;
    };
    for (const restart of notices) {
      while (index < items.length && index + omitted < restart.at) {
        await show(items[index++]!);
        if (pipeEnded) return;
      }
      saySame();
      if (!io.json) out(restartLine(marks().going, restart.attempt));
      // Keep the existing progress event's numeric fallback for older readers.
      if (o.follow) event(io, { event: "run_restarted", attempt: restart.attempt ?? 0 }, stream ? out : undefined);
    }
    while (index < items.length) {
      await show(items[index++]!);
      if (pipeEnded) return;
    }
    saySame();
    // A fully filtered page still has a line to deliver before committing its cursor.
    if (!io.json && hidden) {
      const label = filtered ? "Filters hid " : "--stage " + stage + " filtered out ";
      counts(label + hidden + (hidden === 1 ? " event." : " events."));
      // A failed event can be followed by a successful retry. Only the run
      // read can say how it ended. Keep filtered event details out of view.
      if (hiddenFailure) counts("A hidden event is marked failed.");
      const missing = filter?.timed && items.filter(e => e.at_utc === null).length + (following ? 0 : missingTime);
      if (missing) counts(missing + (missing === 1 ? " event had no valid time." : " events had no valid time."));
    }
  };

  const windowEvents = () => {
    if (!stage && !filtered) return { events: shown };
    // Count each excluded event once, even if several filters rejected it.
    // Neither a discarded page nor an earlier tail belongs to this window.
    const events: RunEvent[] = [];
    let failures = 0;
    for (const item of shown) {
      if (visible(item)) events.push(item);
      else if (item.status === "failed") failures++;
    }
    return {
      events, filtered_out: outside + shown.length - events.length, filtered_failures: outsideFailed + failures,
      ...(stage && { stage_filter: stage }), ...(searching && { search_applied: true }),
      ...(filter?.source && { source_filter: filter.source }),
      ...(filter?.since && { since_utc: filter.since }), ...(filter?.until && { until_utc: filter.until }),
      ...(filter?.timed && { missing_time: missingTime + shown.filter(e => e.at_utc === null).length }),
    };
  };
  const data = (): Record<string, unknown> => ({
    schema: "rightnow-logs.v1",
    run: id,
    attempt,
    restarted,
    // Once, in place of the order's state. A run held before it has a result reads as it always did.
    ...(held && resulted ? { under_review: true } : { order_state: orderState }),
    more_expected: moreExpected,
    ...(o.limit !== undefined ? { limit: o.limit, more } : range && !o.follow && more && { more }),
    ...windowEvents(),
    left_out: leftOut,
    next,
    poll_after_s: pollAfterS(),
    following,
  });

  // Keep an explicit tail across reads. With no --tail, a single read and a follow each keep their own default.
  const readOn = (follow: boolean): Next => logsStep(id, follow && o.limit === undefined, o.tail, next, stage, filter, { limit: o.limit });

  let following = false;
  const stopped = (beforeFirst = false): Result => {
    following = false;
    const place = recorder && partial ? LAST : next;
    const resume = searching ? null : place === LAST ? logsStep(id, true, null, LAST, stage, filter) : readOn(true);
    const instruction = resume ? "Next: " + nextLine(resume) : repeatSearch(place, filter);
    // A blocked pipe cannot carry its own recovery instruction. A consumer that
    // deliberately closed the pipe still exits quietly.
    if (pipeEnded && io.signal?.aborted && !io.json) {
      io.err("Stopped following. The last page may be incomplete. No stop request was sent.\n" + instruction);
    }
    // Retain the original first-read interrupt message and JSON flag alongside the resume cursor.
    const label = beforeFirst ? `${marks().going} Stopped.` : "Stopped following.";
    const notice = `${label} No stop request was sent.`;
    const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
    const continuation = !width ? instruction : !resume ? fitHint(instruction, width) :
      Bun.stringWidth(instruction) > width ? "Next:\n" + nextLine(resume) : instruction;
    return {
      command: "logs",
      data: beforeFirst ? { ...data(), stopped: true } : data(),
      text: `${width ? fitHint(notice, width) : notice}\n${continuation}`,
      ...(resume && { next: [resume] }),
      exit: "stopped",
    };
  };

  const round = async (initial: boolean): Promise<RunEvent[] | null> => {
    // A follow outlives a lost connection (a laptop that slept, a network that dropped): it reads again from its cursor
    // until RightNow answers. Without a terminal it gives up RECONNECT_GIVE_UP_MS after the last read that answered.
    const endless = !io.json && io.tty?.out === true && io.tty.err === true;
    const dim = (s: string): string => dimLine(s, colourOn(io.tty?.err === true));
    // A failure that ends the follow keeps its place: the same error, with the read-on step from the last event shown. A
    // refusal names no such step, since the same read would be refused again (an outdated CLI reads on once updated).
    const resumable = (e: unknown): unknown => {
      if (!(e instanceof CliError)) return e;
      if (isRunMismatch(e) || blocksRetry(e)) return e;
      if (e.exit === "refused" && e.code !== "cli_outdated") return e;
      const resume = readOn(true);
      // A direct sign-out on this events read ends the follow. Keep its local place
      // only under the same confirmed identity. A renewal, /me failure, fixed token
      // or denied permission cannot supply a checkpoint.
      const confirmed = readWorkspaceId();
      if (e.code === "signed_out" && e.human?.action === "sign_in" && answeredNo(e, reading) &&
          !session.fixed && original === session.creds && confirmed && confirmed === original.workspace.id &&
          next && next === delivered && resume.arguments["workspace-id"] === confirmed) {
        return new LogSignOut(e, { id, next, line: searching ? repeatSearch(next, filter) : nextLine(resume) });
      }
      // A bare run ID or a rejected fixed token must not invite a replay either.
      if (e.exit === "auth") return e;
      if (searching) return e;
      const wait = waitUntil(e, clock.now());
      const again = new CliError(e.code, e.message, e.exit, wait ?? e.hint, { next: [...(e.next ?? []), resume], data: e.data, human: e.human });
      return Object.assign(again, { person: `${wait ?? personHint(e, "logs")}\nNext: ${nextLine(resume)}` });
    };
    for (let n = 0; ; n++) {
      try {
        const fresh = await readPages(io.signal, initial);
        retryAt = null;
        if (initial) opening?.back();
        else if (n) {
          moving?.clear();
          if (!io.json) io.err(dim(backLine(clock.now())));
          event(io, { event: "reconnected" });
        }
        lastOk = clock.now();
        lastOkTick = mono();
        return fresh;
      } catch (failed) {
        if (!o.follow || isRunMismatch(failed)) throw failed;
        if (io.signal?.aborted) return null;
        if (initial && failed instanceof BadPage) throw failed;
        if (!passing(failed)) throw initial ? failed : resumable(failed);
        const now = mono();
        const limit = endless ? Infinity : lastOkTick + RECONNECT_GIVE_UP_MS;
        const asked = (askedS(failed) ?? 0) * 1000, wait = waitUntil(failed, clock.now());
        // Hand the wait and cursor back intact if the server's next allowed read is outside this command's budget.
        if (now + asked >= limit) throw resumable(failed);
        const due = Math.min(limit, now + pauseAfter(failed, reconnectMs(n + 1)));
        if (initial) opening?.lost(failed);
        else if ((n === 0 || wait) && !io.json) {
          moving?.clear();
          io.err(dim([n === 0 && lostLine(clock.now(), endless), wait].filter(Boolean).join(" ")));
        }
        retryAt = due;
        if (!initial) event(io, { event: "reconnecting", attempt: n + 1, last_ok_utc: `${new Date(lastOk).toISOString().slice(0, 19)}Z`, ...(wait && { say: wait }) });
        // A timer can wake early. Wall-clock corrections affect the displayed UTC time only.
        for (let left = due - mono(); left > 0 && !io.signal?.aborted; left = due - mono()) {
          await clock.sleep(Math.min(2_147_483_647, Math.ceil(left)), io.signal);
        }
        if (io.signal?.aborted) return null;
        const woke = mono();
        if (woke >= limit) throw resumable(failed instanceof CliError ? remainingPause(failed, woke - now) : failed);
      }
    }
  };

  if (pipeEnded || (o.follow && io.signal?.aborted)) return stopped(true);
  const first = await round(true);
  if (first === null || pipeEnded) return stopped(true);
  if (!stream) {
    if (leftOut > 0 && !io.json) sayOmitted(shown.length, leftOut);
    await sayRound(tail === null ? first : shown, leftOut);
  }
  if (o.follow && io.signal?.aborted) return stopped();

  if (o.follow && (immediate || ((moreExpected || more) && pace !== null))) {
    following = true;
    moving?.set(waiting);
    let unnamedFrom = mono();
    for (;;) {
      if (io.signal?.aborted) break;
      // RightNow says how long to wait before the next read (by who moves the order next): a person still sees a
      // move within a minute. A server that does not say is read in the pauses of unnamedPause.
      if (!immediate) await clock.sleep(typeof pace === "number" ? Math.min(FOLLOW_MAX_MS, Math.max(FOLLOW_MIN_MS, pace * 1000)) : unnamedPause(mono() - unnamedFrom), io.signal);
      if (io.signal?.aborted) break;
      const fresh = await round(false);
      if (fresh === null) break;
      if (typeof pace === "number") unnamedFrom = lastOkTick;
      if (pipeEnded) return stopped();
      if (!stream) await sayRound(fresh);
      // Nothing posts any more: RightNow said so in either word.
      if (!immediate && ((!moreExpected && !more) || pace === null)) break;
    }
    if (io.signal?.aborted) return stopped();
    following = false;
  }

  // The events are already out, one line each: the text only says what comes next (and when there was nothing to show).
  // A run that posts nothing more, or that RightNow says nothing moves any more (no pace to read on at), points to its
  // result. One that may still post reads on from the cursor, and the step an agent gets is the --after read, which also
  // runs over MCP, where --follow does not.
  const none = shown.length === 0 && !outside ? [o.limit !== undefined && more ? "No events on this page." : o.after === null ? "No events yet." : "No new events."] : [];
  const pause = pollAfterS();
  if (pause === null) {
    const result = nextStep(["run"], { name: "id", value: id });
    return { command: "logs", data: data(), text: [...none, `Next: ${nextLine(result)}`].join("\n"), next: [result] };
  }
  const notice = range && more && !o.follow ? [...none, `More events remain. Wait ${pause} s, then continue from this page.`] : o.limit === undefined ? none : [...none, more
    ? `More events available. Wait ${pause} s before reading the next page.`
    : `Wait ${pause} s before checking for new events.`];
  if (searching) return { command: "logs", data: data(), text: [...notice, repeatSearch(next, filter, io)].join("\n") };
  return { command: "logs", data: data(), text: [...notice, `Next: ${nextLine(readOn(moreExpected && !pagesLeft))}`].join("\n"), next: [readOn(false)] };
}
