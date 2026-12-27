import { span } from "./core/clock.ts";
import type { RunEvent } from "./logs/logs.ts";

/**
 * What a coding agent hears while it waits for the end of a run: once when GPU work has begun, once when a first
 * faster version was measured, and each thing that RightNow says of its versions (run-said.ts). A background task speaks
 * only when it ends, so the wait of an agent ends at each of them, says it, and names the same wait again, which then
 * knows what was told: `told` for the two, the number of the last one for the rest. A person's own terminal shows every
 * move by itself and waits in one piece.
 */
export const RUN_NEWS = ["gpu_started", "first_faster"] as const;
export type RunNews = (typeof RUN_NEWS)[number];
/** How far a run was told: nothing since the press on Start, then each of the two. */
export const TOLD = ["press", ...RUN_NEWS] as const;
export type Told = (typeof TOLD)[number];
/** The one word more of the same option: what the run needs at the person's own machine was told, so the next wait speaks of it again only once that changed or came anew. */
export const NEED_TOLD = "machine";
const further = (a: Told, b: Told): boolean => TOLD.indexOf(a) > TOLD.indexOf(b);

/** The stages that need a GPU, as RightNow itself counts a GPU's start. */
const ON_GPU: readonly string[] = ["measuring_stock", "kernel_work", "serving_setup", "confirming", "packaging"];
/** The run host's own word that the GPU runs, or an event of a stage that has one. */
const onGpu = (e: Pick<RunEvent, "source" | "stage" | "step" | "status">): boolean =>
  e.status !== "failed" && ((e.source === "host" && e.step === "gpu_running") || ON_GPU.includes(e.stage));

/** No figure stands here and no gain is promised: a version was faster when it was measured, and the run goes on. */
export const newsSays = (news: RunNews, theirs: boolean): string => news === "first_faster"
  ? "Your run measured a first faster version and goes on: only its end confirms a gain."
  : theirs ? "Your run now works on your own GPUs." : "GPU work on your run has begun, so from now on a stop can cost money.";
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

/**
 * `told`: what the wait before this one had told. Without it only what comes after this wait began is news, and a run
 * that works already is taken as told until its events, read from their first one, say that no GPU runs yet.
 */
export function newsSince(told: Told | undefined, state: string) {
  let known: Told | null = told ?? (state === "waiting" ? "press" : state === "measuring" ? null : "first_faster"), gpu = false;
  return {
    /** Whether GPU work was seen in this attempt or an earlier one of the run. */
    gpu: (): boolean => gpu,
    /** Each page as it is read, an empty one too: a first page without an event says that no GPU runs yet. `whole`: this page began at the first event of the run. */
    events(rows: readonly RunEvent[], whole: boolean): void {
      if (!rows.length && !whole) return;
      gpu ||= rows.some(onGpu);
      known ??= whole && !gpu ? "press" : "gpu_started";
    },
    /** Whether the word that GPU work has begun was not told yet, also where the GPU was seen: from it on a stop can cost money, so it may not come late. */
    awaitsGpu: (): boolean => known === "press",
    /** The news to end this wait with, if there is any. */
    of(now: Told): RunNews | null {
      return now !== "press" && further(now, known ?? "gpu_started") ? now : null;
    },
    /** What the next wait is told, or undefined where nothing is known yet. */
    upTo: (now: Told): Told | undefined => (now !== "press" && (known === null || further(now, known)) ? now : known ?? undefined),
  };
}
