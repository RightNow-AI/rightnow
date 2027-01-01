import { span } from "./core/clock.ts";
import type { RunEvent } from "./logs/logs.ts";

/**
 * What a coding agent hears while it waits for the end of a run. A background task speaks only when it ends, so the wait
 * of an agent ends at each piece of news, says it, and names the same wait again, which then knows what was told: once
 * for each stage that begins, at least NEWS_GAP apart. The end, and whatever needs the person, never wait for that gap.
 * A person's own terminal prints the same sentence for each stage and waits in one piece.
 * Two outcomes keep their own name; a stage is outcome "news" and its own word in the next wait.
 */
export const RUN_NEWS = ["gpu_started", "first_faster"] as const;
export const TOLD = ["press", "gpu_started", "measuring_stock", "kernel_work", "first_faster", "confirming", "last_start"] as const;
export type Told = (typeof TOLD)[number];
export type RunNews = Exclude<Told, "press">;
const STAGES = ["measuring_stock", "kernel_work", "confirming", "last_start"] as const;
export type NewsStage = (typeof STAGES)[number];
/** The one word more of the same option: what the run needs at the person's own machine was told, so the next wait speaks of it again only once that changed or came anew. */
export const NEED_TOLD = "machine";
const further = (a: Told, b: Told): boolean => TOLD.indexOf(a) > TOLD.indexOf(b);

/** The same sentences for a watch and a background wait. No figure stands here and no gain is promised. */
export const NEWS_WORDS = {
  gpu_started: "GPU work on your run has begun. Stopping now can cost money.",
  measuring_stock: "RightNow is measuring your original model.",
  kernel_work: "RightNow is trying new versions of your model.",
  first_faster: "Your run measured a first faster version. The result is still unconfirmed.",
  confirming: "RightNow is checking the result.",
  last_start: "Your kit is made. It starts once more before it is yours.",
} satisfies Record<RunNews, string>;
export function newsSays(news: RunNews, theirs = false): string {
  const line = news === "gpu_started" && theirs ? "Your run has begun. The first minutes are preparation. Then your own GPUs work on it." : NEWS_WORDS[news];
  return `${line} Nothing for you to do.`;
}

/** A single version can be judged many times. Only the result's check is final. Packing alone says nothing about a kit. */
function stageOf(stage: string | null): NewsStage | null {
  if (stage === "measuring_stock" || stage === "confirming") return stage;
  return stage === "kernel_work" || stage === "serving_setup" ? "kernel_work" : null;
}
/** Undefined leaves the current stage alone. A later, closed or skipped stage retires an unsaid one. */
export function eventNews(rows: readonly RunEvent[]): NewsStage | null | undefined {
  let latest: NewsStage | undefined;
  for (let i = rows.length - 1; i >= 0; i--) {
    const e = rows[i]!;
    if (e.stage === "packaging" || e.stage === "done" || e.step === "host_ended") return null;
    const stage = stageOf(e.stage);
    if (!stage || e.step === "target_beyond") continue;
    if (latest && latest !== stage) return null;
    if (e.status === "started") return stage;
    if (e.status === "failed" || e.status === "skipped") return null;
    if (e.status === "done") {
      if (e.step === "stock_answers_recorded" || e.step === "kernel_work_closed" ||
          e.step === "serving_setup_closed" || e.step === "confirming_closed") return null;
      latest = stage;
    }
  }
  return undefined;
}

/** The stages that need a GPU, as RightNow itself counts a GPU's start. */
const ON_GPU: readonly string[] = ["measuring_stock", "kernel_work", "serving_setup", "confirming", "packaging"];
/** The run host's own word that the GPU runs, or an event of a stage that has one. */
const onGpu = (e: Pick<RunEvent, "source" | "stage" | "step" | "status">): boolean =>
  (e.status === "started" || e.status === "done") && ((e.source === "host" && e.step === "gpu_running") || ON_GPU.includes(e.stage));

/**
 * How long the wait of an agent in a shell lasts where nobody typed a limit, in seconds: 100 minutes. A widely used agent
 * host stops a background command after two hours, and a wait that is stopped from outside tells nobody anything.
 */
export const AGENT_WAIT_S = 6_000;
/** What RightNow's own answer holds of a run that simply goes on. A part that it does not hold is left out. */
export interface AtWork { in_line?: true; seconds?: number; original?: boolean; tries?: number }
/** The word of a wait that reached its own limit while the run goes on. No gain is named and nothing is guessed. */
export function atWorkSays(run: AtWork): string {
  if (run.in_line) return "Your run is still in line for a GPU. Nothing for you to do.";
  const did = [run.original ? "the original is measured" : null, run.tries ? `${run.tries} ${run.tries === 1 ? "version was" : "versions were"} tried` : null].filter(x => x !== null).join(" and ");
  return `Your run is still at work${run.seconds === undefined ? "" : `, ${span(run.seconds)} in`}${did ? `: ${did}` : ""}. Nothing for you to do.`;
}
export const NEWS_STEP = "Tell the person data.say word for word now. Then run next again, in the background where you can: the run goes on.";

const MINUTE = 60_000, NEWS_GAP = 15 * MINUTE;
/** What a wait hands to the next one, so that several short waits tell what one long wait would. */
export interface NewsCursor {
  /** When the last piece of news was told. */
  at?: number;
  /** A stage that began and is not told yet, and since when. */
  pending?: { stage: NewsStage; since: number };
  /** What was told, while --told says "machine". */
  prior?: Told;
  /** Since when the person's own machine has not taken the run, or looks through the model's files. */
  silent?: { state: "waiting" | "checking"; at: number };
}
/** AT[.STAGE.SINCE][.PRIOR][+waiting.TIME or +checking.TIME], or null for anything else. */
export function readNewsCursor(value: string): NewsCursor | null {
  const m = /^(\d{1,15})(?:\.([a-z_]+)\.(\d{1,15}))?(?:\.([a-z_]+))?(?:\+(waiting|checking)\.(\d{1,15}))?$/.exec(value);
  if (!m) return null;
  const stage = STAGES.find(w => w === m[2]), prior = TOLD.find(w => w === m[4]);
  if ((m[2] && !stage) || (m[4] && !prior)) return null;
  return {
    ...(Number(m[1]) > 0 && { at: Number(m[1]) }), ...(stage && { pending: { stage, since: Number(m[3]) } }), ...(prior && { prior }),
    ...(m[5] && { silent: { state: m[5] as "waiting" | "checking", at: Number(m[6]) } }),
  };
}

/**
 * `told`: what the wait before this one had told. Without it only what comes after this wait began is news, and a run
 * that works already is taken as told until its events, read from their first one, say that no GPU runs yet.
 */
export function newsSince(told: Told | undefined, state: string, before: NewsCursor = {}, clock = Date.now) {
  let known: Told | null = told ?? before.prior ?? (state === "waiting" ? "press" : state === "measuring" ? null : "first_faster"), gpu = false;
  let pending = before.pending, open = false, read: NewsStage | null | undefined;
  const fresh = told === undefined && before.prior === undefined && state !== "waiting" && !pending;
  const upTo = (now: Told): Told | undefined => now !== "press" && (known === null || further(now, known)) ? now : known ?? undefined;
  /** The stage under way, null where it is over. `first`: this wait found the run there, so whoever typed it now is not told of it. */
  const stage = (word: NewsStage | null | undefined, first = false): void => {
    if (word === null) pending = undefined;
    else if (word !== undefined && first && fresh) known = upTo(word)!;
    else if (word !== undefined && further(word, known ?? "gpu_started") && (!pending || further(word, pending.stage))) pending = { stage: word, since: clock() };
  };
  return {
    stage,
    /** This wait found the run at work on its GPU: no news to whoever typed it now. */
    started(): void { known ??= "gpu_started"; },
    /** Whether GPU work was seen in this attempt or an earlier one of the run. */
    gpu: (): boolean => gpu,
    /** Each page as it is read, an empty one too: a first page without an event says that no GPU runs yet. `whole`: the pages began at the first event of the run. Only the last of several pages (`more`) says what goes on now. */
    events(rows: readonly RunEvent[], whole: boolean, more = false): void {
      gpu ||= rows.some(onGpu);
      const now = eventNews(rows);
      if (now !== undefined) read = now;
      open = more;
      if (more) return;
      known ??= whole && !gpu ? "press" : "gpu_started";
      // The last start of a finished kit is on no event: what came before it cannot end it.
      if (read !== null || pending?.stage !== "last_start") stage(read, whole);
      read = undefined;
    },
    /** Whether the word that GPU work has begun was not told yet, also where the GPU was seen: from it on a stop can cost money, so it may not come late. */
    awaitsGpu: (): boolean => known === "press",
    /** The news to end this wait with, if there is any. `now`: how far the run itself is. */
    of(now: Told): RunNews | null {
      if (open) return null;
      if (known === "press") return now === "press" ? null : now;
      if (before.at !== undefined && clock() - before.at < NEWS_GAP) return null;
      if (pending && further(pending.stage, now)) {
        // Of two stages within a minute only the later one is told.
        if (clock() - pending.since < MINUTE) return null;
        now = pending.stage;
      }
      return now !== "press" && further(now, known ?? "gpu_started") ? now : null;
    },
    /** What the next wait is told, or undefined where nothing is known yet. */
    upTo,
    /** The place for the next wait. `spoke`: this one ends with something to say, so the gap begins anew. `machine`: --told holds that word. */
    cursor(news: RunNews | undefined, spoke: boolean, machine: boolean, silent?: NewsCursor["silent"]): string | undefined {
      const at = spoke ? clock() : before.at, left = pending && (!news || further(pending.stage, news)) ? pending : undefined, prior = machine ? known : null;
      if (at === undefined && !left && !prior && !silent) return undefined;
      return [at ?? 0, ...(left ? [left.stage, left.since] : []), ...(prior ? [prior] : [])].join(".") + (silent ? `+${silent.state}.${silent.at}` : "");
    },
  };
}
