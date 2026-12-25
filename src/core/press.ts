/**
 * Ctrl-C at a person's own terminal while a run that is paid hangs on this computer. One wrong key ends no such run: the first
 * press says what a second one does, and only a second one within AGAIN_MS is their word. Before Start, and wherever nothing
 * paid hangs on it, a press counts at once, as it always did. A closed window, a kill and `rightnow connect --stop` come by
 * other ways and never through here.
 */
export const AGAIN_MS = 10_000;
/** Said after the first press, before anything ends. The other way, for whoever only needs the GPU for a while, stands behind it (own/road.ts ownPause). */
export const PAID_PRESS = [
  "This run is paid. Press Ctrl-C again within 10 seconds to end it for good.",
  "Else it goes on.",
] as const;

export interface PressDeps {
  /** Whether a paid run hangs on this computer in this very moment. */
  paid(): boolean;
  /** PAID_PRESS, for the screen. */
  says(lines: readonly string[]): void;
  /** A clock that nobody sets, in milliseconds. */
  now?(): number;
}
/** The call for one press. True: it counts, and what works here ends. */
export function pressCounts({ paid, says, now = () => performance.now() }: PressDeps): () => boolean {
  let first: number | null = null;
  return () => {
    if (!paid()) return true;
    const at = now();
    if (first !== null && at - first <= AGAIN_MS) return true;
    // Taken down before it is said: a screen that takes no line makes no third press out of the second.
    first = at;
    try { says(PAID_PRESS); } catch { /* the next press counts all the same */ }
    return false;
  };
}
