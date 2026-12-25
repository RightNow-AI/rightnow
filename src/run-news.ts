import type { RunEvent } from "./logs/logs.ts";

/**
 * What a coding agent hears while it waits for the end of a run: once when GPU work has begun, and once when a first
 * faster version was measured. A background task speaks only when it ends, so the wait of an agent ends at each of the
 * two, says one sentence, and names the same wait again, which then knows what was told. Never more often. A person's
 * own terminal shows every move by itself and waits in one piece.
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
    /** `whole`: this page began at the first event of the run. */
    events(rows: readonly RunEvent[], whole: boolean): void {
      gpu ||= rows.some(onGpu);
      known ??= whole && !gpu ? "press" : "gpu_started";
    },
    /** Whether the word that GPU work has begun is still to come: from it on a stop can cost money, so it may not come late. */
    awaitsGpu: (): boolean => known === "press" && !gpu,
    /** The news to end this wait with, if there is any. */
    of(now: Told): RunNews | null {
      return now !== "press" && further(now, known ?? "gpu_started") ? now : null;
    },
    /** What the next wait is told, or undefined where nothing is known yet. */
    upTo: (now: Told): Told | undefined => (now !== "press" && (known === null || further(now, known)) ? now : known ?? undefined),
  };
}
