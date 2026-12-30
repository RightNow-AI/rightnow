/**
 * Ctrl-C at a person's own terminal while a run that is paid hangs on this computer. One wrong key ends no such run: the first
 * press says what a second one does, and only a second one within AGAIN_MS is their word. Start can have been pressed since
 * the last answer about an offer. A closed window, a kill and `rightnow connect --stop` come by
 * other ways and never through here.
 */
export const AGAIN_MS = 10_000;
/** The permanent line must stand on its own. A moving line may be clipped or unreadable. */
const warning = "This run is paid. Press Ctrl-C again within 10 seconds to end it for good.";
export const PAID_PRESS = { moves: warning, still: warning } as const;
export const OFFER_PRESS = "Press Ctrl-C again within 10 seconds to take this computer back. If Start went through, that ends the paid run.";
/** The same where RightNow takes back an unused computer and no other (its catalog's `withdraws_unused`). */
export const OFFER_PRESS_UNUSED = "Press Ctrl-C again within 10 seconds to take this computer back. If Start went through, the paid run is not ended.";

export interface PressDeps {
  /** Whether a paid run may hang on this computer now. */
  paid(): boolean;
  /** The first press was heard: PAID_PRESS, for the screen. */
  says(): void;
  /** A clock that nobody sets, in milliseconds. */
  now?(): number;
}
/** A terminal can also supply its own counter to the questions it hosts. */
export type PressCounter = (() => boolean) & { reset?(): void };
/** The call for one press. True: it counts, and what works here ends. */
export function pressCounts({ paid, says, now = () => performance.now() }: PressDeps) {
  let first: number | null = null;
  const count = () => {
    if (!paid()) return true;
    const at = now();
    if (first !== null && at - first <= AGAIN_MS) return true;
    // Taken down before it is said: a screen that takes no line makes no third press out of the second.
    first = at;
    try { says(); } catch { /* the next press counts all the same */ }
    return false;
  };
  return Object.assign(count, { reset() { first = null; } });
}

/**
 * Set where a person picked "Take this computer back" in the list of `rightnow`: it was offered to them for an unused offer alone.
 * The stop that follows reads it once. A run that somebody pays for since then goes on, and ends only by a stop of its own.
 */
export const TAKES_UNUSED = { picked: false };
